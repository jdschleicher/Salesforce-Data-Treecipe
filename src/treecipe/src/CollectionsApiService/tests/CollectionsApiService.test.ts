
import * as vscode from 'vscode';
import * as fs from 'fs';
import { DatasetInsertAttemptService } from '../../DatasetInsertAttemptService/DatasetInsertAttemptService';
import * as os from 'os';
import * as path from 'path';
import { CollectionsApiService, INSERT_DATA_SET_ORG_PICKER_PLACEHOLDER, INSERT_REQUEST_FAILED_STATUS_CODE, INSERT_RESULTS_FILE_MISSING_TEXT, INSERT_VIEW_ERRORS_LABEL } from '../CollectionsApiService';
import { VSCodeWorkspaceService } from '../../VSCodeWorkspace/VSCodeWorkspaceService';
import { MockCollectionsApiService } from './mocks/MockCollectionsApiService';
import { ConfigurationService } from '../../ConfigurationService/ConfigurationService';
import { SalesforceOrgService } from '../../SalesforceOrgService/SalesforceOrgService';
import { RecordTypeService } from '../../RecordTypeService/RecordTypeService';
import { MissingTreecipeConfigurationError } from '../../ErrorHandlingService/MissingTreecipeConfigurationError';
import { RecipeYamlScalar } from '../../RecipeYamlScalar/RecipeYamlScalar';

jest.mock('vscode', () => ({
    workspace: {
        workspaceFolders: undefined,
        fs: {
            readFile: jest.fn()
        },
    },
    Uri: {
        file: (path: string) => ({ fsPath: path })
    },
    window: {
        showErrorMessage: jest.fn(),
        showWarningMessage: jest.fn(),
        showInformationMessage: jest.fn(),
        showQuickPick: jest.fn(),
        showInputBox: jest.fn(),
        withProgress: jest.fn()
    },
    ProgressLocation: { Window: 10, Notification: 15 },
    ThemeIcon: jest.fn().mockImplementation(
        (name) => ({ id: name })
    )

}), { virtual: true });


describe('Shared tests for CollectionsApiService', () => {

    describe('getConnectionFromAlias', () => {

        // THE INSERT PATH AND THE RECIPE COCKPIT'S DESCRIBE PATH RESOLVE AN ORG THROUGH ONE HELPER
        test('resolves the org through the shared SalesforceOrgService connection helper', async () => {

            const fakeConnection = { describe: jest.fn() };
            const getConnectionSpy = jest.spyOn(SalesforceOrgService, 'getConnection').mockResolvedValue(fakeConnection as any);

            expect(await CollectionsApiService.getConnectionFromAlias('devhub')).toBe(fakeConnection);
            expect(getConnectionSpy).toHaveBeenCalledWith('devhub');

        });

    });

    describe('promptForDataSetObjectsPathVSCodeQuickItems', () => {

        const multiDomainWorkspaceFixture = path.resolve(__dirname, '../../ConfigurationService/tests/mocks/multiDomainWorkspace');
        let workspaceRoot: string;
        let selectedFakerServiceSpy: jest.SpyInstance;

        const addDataSet = (homeFolderPath: string, dataSetName: string) =>
            fs.mkdirSync(path.join(workspaceRoot, homeFolderPath, 'FakeDataSets', dataSetName), { recursive: true });
        const readOfferedItems = () => (vscode.window.showQuickPick as jest.Mock).mock.calls[0][0] as vscode.QuickPickItem[];
        const readOfferedLabelsAndDescriptions = () => readOfferedItems().map(({ label, description }) => [label, description]);
        const useMultiDomainWorkspace = () => fs.cpSync(multiDomainWorkspaceFixture, workspaceRoot, { recursive: true });
        const writeConfiguration = (homeFolderPath: string, configurationText = '{"salesforceObjectsPath":"./force-app/objects"}') => {
            fs.mkdirSync(path.join(workspaceRoot, homeFolderPath), { recursive: true });
            fs.writeFileSync(path.join(workspaceRoot, homeFolderPath, 'treecipe.config.json'), configurationText);
        };

        beforeEach(() => {

            workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'data-set-picker-'));
            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(workspaceRoot);
            selectedFakerServiceSpy = jest.spyOn(ConfigurationService, 'getSelectedDataFakerServiceConfig').mockReturnValue('snowfakery');
            jest.spyOn(ConfigurationService, 'getWorkspaceScopedExtensionConfigValue').mockReturnValue(undefined);
            jest.spyOn(ConfigurationService, 'setExtensionConfigValue').mockResolvedValue(true);
            // MODULE-FACTORY jest.fn()s, WHICH restoreMocks DOES NOT RESET
            (vscode.window.showQuickPick as jest.Mock).mockReset();
            (vscode.window.showWarningMessage as jest.Mock).mockReset();
            (vscode.window.withProgress as jest.Mock).mockImplementation((_progressOptions, task) => task());

        });

        afterEach(() => {
            fs.rmSync(workspaceRoot, { recursive: true, force: true });
        });

        test('given only a root home, offers its data sets of the selected faker service exactly as before homes, and returns the pick', async () => {

            writeConfiguration('treecipe');
            addDataSet('treecipe', 'dataset-2026-01-01');
            addDataSet('treecipe', 'dataset-fakerjs-2026-01-02');
            (vscode.window.showQuickPick as jest.Mock).mockImplementation(async (items: vscode.QuickPickItem[]) => items[0]);

            const selection = await CollectionsApiService.promptForDataSetObjectsPathVSCodeQuickItems();

            expect(readOfferedItems()).toEqual([{
                label: './treecipe/FakeDataSets/dataset-2026-01-01/',
                description: 'Directory',
                iconPath: { id: 'folder' },
                detail: `${workspaceRoot}/treecipe/FakeDataSets/dataset-2026-01-01`
            }]);
            expect(selection).toBe(readOfferedItems()[0]);
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        });

        test('given faker-js is selected, offers only faker-js data sets, and a dismissed picker answers undefined', async () => {

            selectedFakerServiceSpy.mockReturnValue('faker-js');
            useMultiDomainWorkspace();
            addDataSet('domains/sales/treecipe', 'dataset-2026-01-01');
            addDataSet('domains/sales/treecipe', 'dataset-fakerjs-2026-01-02');
            (vscode.window.showQuickPick as jest.Mock).mockResolvedValue(undefined);

            expect(await CollectionsApiService.promptForDataSetObjectsPathVSCodeQuickItems()).toBeUndefined();
            expect(readOfferedLabelsAndDescriptions()).toEqual([['./domains/sales/treecipe/FakeDataSets/dataset-fakerjs-2026-01-02/', 'domains/sales/treecipe']]);

        });

        // domains/legacy HAS A REFUSED OBJECTS PATH, WHICH INSERTING DOES NOT READ; domains/service HAS NO FakeDataSets FOLDER
        test('given domain homes, lists every home\'s data sets, root first, each labelled with its home', async () => {

            useMultiDomainWorkspace();
            addDataSet('treecipe', 'dataset-root');
            addDataSet('domains/sales/treecipe', 'dataset-sales');
            addDataSet('domains/legacy/treecipe', 'dataset-legacy');

            await CollectionsApiService.promptForDataSetObjectsPathVSCodeQuickItems();

            expect(readOfferedLabelsAndDescriptions()).toEqual([
                ['./treecipe/FakeDataSets/dataset-root/', 'treecipe'],
                ['./domains/legacy/treecipe/FakeDataSets/dataset-legacy/', 'domains/legacy/treecipe'],
                ['./domains/sales/treecipe/FakeDataSets/dataset-sales/', 'domains/sales/treecipe']
            ]);
            expect(readOfferedItems()[2].detail).toBe(`${workspaceRoot}/domains/sales/treecipe/FakeDataSets/dataset-sales`);

        });

        test('given a root FakeDataSets folder and no config beside it, still offers its data sets', async () => {

            addDataSet('treecipe', 'dataset-root');

            await CollectionsApiService.promptForDataSetObjectsPathVSCodeQuickItems();

            expect(readOfferedLabelsAndDescriptions()).toEqual([['./treecipe/FakeDataSets/dataset-root/', 'Directory']]);

        });

        test('given a domain FakeDataSets folder, or one data set, linked outside the workspace, never offers it', async () => {

            const outsideFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'data-set-picker-outside-'));

            try {

                fs.mkdirSync(path.join(outsideFolder, 'dataset-outside'));
                useMultiDomainWorkspace();
                addDataSet('domains/sales/treecipe', 'dataset-sales');
                fs.symlinkSync(path.join(outsideFolder, 'dataset-outside'), path.join(workspaceRoot, 'domains/sales/treecipe/FakeDataSets/dataset-linked'), 'junction');
                fs.symlinkSync(outsideFolder, path.join(workspaceRoot, 'domains/service/treecipe/FakeDataSets'), 'junction');

                await CollectionsApiService.promptForDataSetObjectsPathVSCodeQuickItems();

                expect(readOfferedLabelsAndDescriptions()).toEqual([['./domains/sales/treecipe/FakeDataSets/dataset-sales/', 'domains/sales/treecipe']]);

            } finally {
                fs.rmSync(outsideFolder, { recursive: true, force: true });
            }

        });

        test('given domain configs that cannot be read, warns with the first one\'s file, escaped, and still offers the others', async () => {

            useMultiDomainWorkspace();
            addDataSet('domains/sales/treecipe', 'dataset-sales');
            writeConfiguration('domains/[a](command:evil)/treecipe', 'not json');
            writeConfiguration('domains/broken/treecipe', 'not json');
            // THE ROOT'S DATA SETS ARE LISTED ANYWAY, SO ITS CONFIG IS NOT PART OF THE WARNING
            writeConfiguration('treecipe', 'not json');

            await CollectionsApiService.promptForDataSetObjectsPathVSCodeQuickItems();

            expect(vscode.window.showWarningMessage).toHaveBeenCalledTimes(1);
            const [warningText] = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0];
            expect(warningText).toContain('could not be read as JSON');
            expect(warningText).toContain('1 more could not be read either.');
            expect(warningText).not.toContain('[a](command:evil)');
            expect(readOfferedItems()).toHaveLength(1);

        });

        test('given one domain FakeDataSets folder that cannot be listed, names it in the warning and offers the other homes', async () => {

            useMultiDomainWorkspace();
            addDataSet('domains/sales/treecipe', 'dataset-sales');
            addDataSet('domains/service/treecipe', 'dataset-service');
            const listDataSets = VSCodeWorkspaceService.getDataSetDirectoryQuickPickItemsByStartingDirectoryPath.bind(VSCodeWorkspaceService);
            jest.spyOn(VSCodeWorkspaceService, 'getDataSetDirectoryQuickPickItemsByStartingDirectoryPath').mockImplementation(async (folderPath, items, fakerService) => {
                if ( folderPath.includes('domains/sales') ) { throw new Error('EACCES: permission denied'); }
                return listDataSets(folderPath, items, fakerService);
            });

            await CollectionsApiService.promptForDataSetObjectsPathVSCodeQuickItems();

            expect(readOfferedLabelsAndDescriptions()).toEqual([['./domains/service/treecipe/FakeDataSets/dataset-service/', 'domains/service/treecipe']]);
            expect((vscode.window.showWarningMessage as jest.Mock).mock.calls[0][0]).toContain('"domains/sales/treecipe/FakeDataSets" could not be read: EACCES');

        });

        test('given homes but no data set of the selected faker service, says what to run and opens no picker', async () => {

            useMultiDomainWorkspace();
            addDataSet('domains/sales/treecipe', 'dataset-fakerjs-2026-01-02');

            expect(await CollectionsApiService.promptForDataSetObjectsPathVSCodeQuickItems()).toBeUndefined();

            expect(vscode.window.showQuickPick).not.toHaveBeenCalled();
            expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(expect.stringMatching(/^No snowfakery data set was found .*"Run Faker by Recipe"/));

        });

        test('given no home anywhere, throws the missing-config error every command shares', async () => {

            await expect(CollectionsApiService.promptForDataSetObjectsPathVSCodeQuickItems()).rejects.toBeInstanceOf(MissingTreecipeConfigurationError);
            expect(vscode.window.showQuickPick).not.toHaveBeenCalled();

        });

        test('given no workspace folder, answers undefined without searching', async () => {

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(undefined);
            const resolveTreecipeHomesSpy = jest.spyOn(ConfigurationService, 'resolveTreecipeHomes');

            expect(await CollectionsApiService.promptForDataSetObjectsPathVSCodeQuickItems()).toBeUndefined();
            expect(resolveTreecipeHomesSpy).not.toHaveBeenCalled();

        });

    });

    describe('getExpectedSalesforceOrgToInsertAgainst', () =>{

        test('picks from the orgs the Salesforce CLI reports connected and returns the chosen org\'s detail, never a typed alias, saying production is refused', async () => {

            const promptSpy = jest.spyOn(SalesforceOrgService, 'promptForAuthorizedOrg').mockResolvedValue({ targetOrgIdentifier: 'qa', username: 'qa@example.com.qa', alias: 'qa' });

            expect(await CollectionsApiService.getExpectedSalesforceOrgToInsertAgainst()).toEqual({ targetOrgIdentifier: 'qa', username: 'qa@example.com.qa', alias: 'qa' });
            expect(promptSpy).toHaveBeenCalledWith(INSERT_DATA_SET_ORG_PICKER_PLACEHOLDER);
            expect(INSERT_DATA_SET_ORG_PICKER_PLACEHOLDER).toContain('production orgs are refused');
            expect(vscode.window.showInputBox).not.toHaveBeenCalled();

        });

        test('given the picker dismissed or no connected org, returns undefined', async () => {

            jest.spyOn(SalesforceOrgService, 'promptForAuthorizedOrg').mockResolvedValue(undefined);

            expect(await CollectionsApiService.getExpectedSalesforceOrgToInsertAgainst()).toBeUndefined();

        });

    });

    describe('promptForAllOrNoneInsertDecision', () => {

        test('should have should return true when selected', async () => {
         
            const expectedTrueSelection = { detail: 'true' } as vscode.QuickPickItem;
            (vscode.window.showQuickPick as jest.Mock).mockResolvedValue(expectedTrueSelection);
    
            const actualSelection = await CollectionsApiService.promptForAllOrNoneInsertDecision();
            expect(actualSelection).toBe(true);

        });

        test('given false selection made, should return undefined', async () => {

            const expectedFalseSelection = { detail: 'false' } as vscode.QuickPickItem;
            (vscode.window.showQuickPick as jest.Mock).mockResolvedValue(expectedFalseSelection);
        
            const actualSelection = await CollectionsApiService.promptForAllOrNoneInsertDecision();
            expect(actualSelection).toBe(false);
    
        });

        test('given no selection made, should return undefined', async () => {

            (vscode.window.showQuickPick as jest.Mock).mockResolvedValue(undefined);
    
            const result = await CollectionsApiService.promptForAllOrNoneInsertDecision();
            expect(result).toBeUndefined();
    
        });

    });

    describe('getAllOrNoneQuickPickItemSelections', () => {

        test('given expected values, returns expected details for all or None selections', () => {

            const actualAllOrNoneSelections = CollectionsApiService.getAllOrNoneQuickPickItemSelections();

            expect(actualAllOrNoneSelections[0].detail).toBe('true');
            expect(actualAllOrNoneSelections[1].detail).toBe('false');

        });

    });

    describe('updateCompleteCollectionApiSobjectResults', () => {

        test('given mocked failed and success, returns expected details for all or None selections', () => {

            let initialCollectionApiResults: Record<string, Record<string, any[]>> = {
                'SuccessResults' : {},
                'FailureResults' : {}
            };
            const expectedObjectName = 'Account';
            const mockSobjectCollectionApiResults = MockCollectionsApiService.getMockCombinedSuccessAndFailureCollectionResults();
            const fakeSalesforceCoreConnection = MockCollectionsApiService.getSimpleCoreConnectionMock();
            const actualAllSobjectCollectionResults = CollectionsApiService.updateCompleteCollectionApiSobjectResults(
                initialCollectionApiResults,
                mockSobjectCollectionApiResults,
                expectedObjectName,
                fakeSalesforceCoreConnection
            );
        
            const countOfAccountSuccessResults = actualAllSobjectCollectionResults.SuccessResults[expectedObjectName].length;
            const countOfAccountFailureResults = actualAllSobjectCollectionResults.FailureResults[expectedObjectName].length;

            expect(countOfAccountSuccessResults).toBe(3);
            expect(countOfAccountFailureResults).toBe(2);

        });

    });

    describe('updateCompleteCollectionApiSobjectResults', () => {
      
        test('given successfull records should add successful records to SuccessResults', () => {
            
            let allCollectionApiFilesSobjectResults: Record<string, Record<string, any[]>> = {
                'SuccessResults' : {},
                'FailureResults' : {}
            };

            const fakeSalesforceConnection = MockCollectionsApiService.getSimpleCoreConnectionMock();
            const expectedSuccessfulResults = MockCollectionsApiService.getMockedCollectionApiSuccessfulResults();
 
            const sobjectApiName = 'mockSObjectApiName';
        
            allCollectionApiFilesSobjectResults = CollectionsApiService.updateCompleteCollectionApiSobjectResults(
                allCollectionApiFilesSobjectResults,
                expectedSuccessfulResults,
                sobjectApiName,
                fakeSalesforceConnection
            );
        
            const actualCountOfSuccessResults = Object.values(allCollectionApiFilesSobjectResults.SuccessResults)[0].length;
            const expectedCountOfSucessResults = expectedSuccessfulResults.length;
            expect(actualCountOfSuccessResults).toBe(expectedCountOfSucessResults);
        
        });
        
        test('given fake failure and successful tests, should add to expected FailureResults and SuccessResults maps', () => {
            
            let allCollectionApiFilesSobjectResults: Record<string, Record<string, any[]>> = {
                'SuccessResults' : {},
                'FailureResults' : {}
            };

            const sObjectResults = MockCollectionsApiService.getMockCombinedSuccessAndFailureCollectionResults();
            const sobjectApiName = 'mockSObjectApiName';
            const fakeSalesforceConnection = MockCollectionsApiService.getSimpleCoreConnectionMock();

            const spyAddItemsToRecordMap = jest.spyOn(CollectionsApiService, 'addItemToRecordMap');

            allCollectionApiFilesSobjectResults = CollectionsApiService.updateCompleteCollectionApiSobjectResults(
                allCollectionApiFilesSobjectResults,
                sObjectResults,
                sobjectApiName,
                fakeSalesforceConnection
            );

            const expectedSuccessResultsCount = 3;
            const actualCountOfSuccessResults = Object.values(allCollectionApiFilesSobjectResults.SuccessResults)[0].length;
            expect(actualCountOfSuccessResults).toBe(expectedSuccessResultsCount);
            
            const expectedFailureResultsCount = 2;
            const actualCountOfFailureResults = Object.values(allCollectionApiFilesSobjectResults.FailureResults)[0].length;
            expect(actualCountOfFailureResults).toBe(expectedFailureResultsCount);
        
            // not sure how useful this spy test is but with the expected combined mock sobject results being 5 we can confirm its making the expected amount of map updates
            const expectedCountOfSocjectResults = sObjectResults.length;
            expect(spyAddItemsToRecordMap).toHaveBeenCalledTimes(expectedCountOfSocjectResults);

        });

    });

    describe('addItemToRecordMap', () => {
        
        test('given expected records for existing key, should add an item to an existing key in the recordMap', () => {
          
            const expectedExistingRecord = {
                id: 1, name: 'Item 1'
            };
            const recordMap: Record<string, any[]> = {
                'existingKey': [
                    expectedExistingRecord
                ]
            };

            const key = 'existingKey';
            const newRecordToAddToExistingKey = { id: 2, name: 'Item 2' };
        
            const updatedRecordMap = CollectionsApiService.addItemToRecordMap(recordMap, key, newRecordToAddToExistingKey);
        
            expect(updatedRecordMap[key]).toHaveLength(2);
            expect(updatedRecordMap[key]).toEqual(
                expect.arrayContaining([
                    expect.objectContaining(expectedExistingRecord),
                    expect.objectContaining(newRecordToAddToExistingKey),
                ])
            );

        });
      
        test('given empty map, should create a new key and add the item when the key does not exist in the recordMap', () => {
            
            const recordMap: Record<string, any[]> = {};
            const key = 'newKey';
            const newRecordForNewKey = { id: 2, name: 'Item 2' };
        
            const updatedRecordMap = CollectionsApiService.addItemToRecordMap(recordMap, key, newRecordForNewKey);
        
            expect(updatedRecordMap[key]).toHaveLength(1);
            expect(updatedRecordMap[key]).toEqual([expect.objectContaining(newRecordForNewKey)]);

        });
      
 
    });

    describe('getObjectNameFromCollectionsApiFilePath', () => {

        test('given non matching collections api file name pattern, returns null, ', async() => {

            const nonmatchingFileName = 'thiswontwork.json';

            const actualObjectName = CollectionsApiService.getObjectNameFromCollectionsApiFilePath(nonmatchingFileName);

            expect(actualObjectName).toBeNull();

        });

        test('given matching collections api file name pattern, returns object name from file name, ', async() => {

            const expectedObjectName = 'theObjectInTheForest';
            const nonmatchingFileName = `collectionsApi-${expectedObjectName}.json`;

            const actualObjectName = CollectionsApiService.getObjectNameFromCollectionsApiFilePath(nonmatchingFileName);

            expect(actualObjectName).toBe(expectedObjectName);

        });

    });

    describe('getTreecipeObjectsWrapperDetailByDataSetDirectoriesToFilesMap', () => {

        test('given mocked file content with expected treecipe json returns expected treecipe info wrapper detail', async() => {

            const fakeJsonTreecipeObjectInfoWrapper = MockCollectionsApiService.getFakeTreecipeObjectInfoWrapperJson();
            jest.spyOn(VSCodeWorkspaceService, 'getFileContentByPath').mockReturnValue(Promise.resolve(fakeJsonTreecipeObjectInfoWrapper));
            
            const datasetChildFoldersToFilesMap = {
                "someDirectory": ["file1", "file2"],
                "BaseArtifactFiles": ["originalTreecipeWrapper_123.json", "otherFile.json"]
            };
            const actualTreecipeObjectInfoWrapper = await CollectionsApiService.getTreecipeObjectsWrapperDetailByDataSetDirectoriesToFilesMap(datasetChildFoldersToFilesMap);

            expect(actualTreecipeObjectInfoWrapper.propertyone).toBe('fakevalue'); 
        
        });

        test('given a datasetSource.json listed before the wrapper copy, still reads the wrapper copy', async() => {

            const fakeJsonTreecipeObjectInfoWrapper = MockCollectionsApiService.getFakeTreecipeObjectInfoWrapperJson();
            const getFileContentSpy = jest.spyOn(VSCodeWorkspaceService, 'getFileContentByPath').mockReturnValue(Promise.resolve(fakeJsonTreecipeObjectInfoWrapper));

            const datasetChildFoldersToFilesMap = {
                "BaseArtifactFiles": [
                    "/dataset/BaseArtifactFiles/datasetSource.json",
                    "/dataset/BaseArtifactFiles/originalRecipe-recipe--Account-ONLY-2026-09-01T08-00-00.yml",
                    "/dataset/BaseArtifactFiles/originalTreecipeWrapper-treecipeObjectsWrapper-2026-09-01T08-00-00.json"
                ]
            };
            await CollectionsApiService.getTreecipeObjectsWrapperDetailByDataSetDirectoriesToFilesMap(datasetChildFoldersToFilesMap);

            expect(getFileContentSpy).toHaveBeenCalledTimes(1);
            expect(getFileContentSpy).toHaveBeenCalledWith("/dataset/BaseArtifactFiles/originalTreecipeWrapper-treecipeObjectsWrapper-2026-09-01T08-00-00.json");

        });

    });

    describe('updateReferenceIdMapWithCreatedRecords', () => {
        test('should update the map with created record IDs when reference IDs are not already present', () => {
            
            const objectReferenceIdToOrgCreatedRecordIdMap: Record<string, string> = {};
            
            const sObjectResults = [
                { id: '001ABC' },
                { id: '002DEF' },
            ];
    
            const orderedCollectionsApiRecordsDetailJustUpserted = [
                { attributes: { referenceId: 'ref1' } },
                { attributes: { referenceId: 'ref2' } },
            ];
    
            const result = CollectionsApiService.updateReferenceIdMapWithCreatedRecords(
                objectReferenceIdToOrgCreatedRecordIdMap,
                sObjectResults,
                orderedCollectionsApiRecordsDetailJustUpserted
            );
    
            expect(result).toEqual({
                ref1: '001ABC',
                ref2: '002DEF',
            });

        });
    
        test('should not overwrite existing reference IDs in the map', () => {
           
            const objectReferenceIdToOrgCreatedRecordIdMap: Record<string, string> = {
                ref1: 'newlyCreatedId',
            };
            
            const collectionApiJsonToBeInserted = [
                { id: '001ABC' },
                { id: '002DEF' },
            ];
    
            const orderedCollectionsApiRecordsDetailJustUpserted = [
                // ref1 key already exists in objectReferenceIdToOrgCreatedRecordIdMap, so ref1 wont be overwritten with ID
                { attributes: { referenceId: 'ref1' } }, 
                { attributes: { referenceId: 'ref2' } },
            ];
    
            const result = CollectionsApiService.updateReferenceIdMapWithCreatedRecords(
                objectReferenceIdToOrgCreatedRecordIdMap,
                collectionApiJsonToBeInserted,
                orderedCollectionsApiRecordsDetailJustUpserted
            );
    
            expect(result).toEqual({
                ref1: 'newlyCreatedId',
                ref2: '002DEF',
            });
        });
    
        test('should handle empty input arrays gracefully', () => {
            
            const objectReferenceIdToOrgCreatedRecordIdMap: Record<string, string> = {};
    
            const result = CollectionsApiService.updateReferenceIdMapWithCreatedRecords(
                objectReferenceIdToOrgCreatedRecordIdMap,
                [],
                []
            );
    
            expect(result).toEqual({});

        });

    });


    describe('updateLookupReferencesInCollectionApiJson', () => {
    
        test('should replace reference IDs with corresponding record IDs', () => {

            const objectReferenceIdToOrgCreatedRecordIdMap = {
                Order__c_Reference_1__Order__c_NickName: '001ABC',
                Product__c_Reference_1__Product__c_NickName: '002DEF',
            };

            const collectionsApiJson = `
            {
                "allOrNone": true,
                "records": [
                {
                "attributes": {
                    "type": "Order_Item__c",
                    "referenceId": "Order_Item__c_Reference_1__Order_Item__c_NickName"
                },
                "Order__c": "Order__c_NickName",
                "Price__c": "632.01",
                "Product__c": "Product__c_NickName",
                "Qty_L__c": "13077\n",
                "Qty_M__c": "517818\n",
                "Qty_S__c": "294768\n"
                },
                {
                "attributes": {
                    "type": "Order_Item__c",
                    "referenceId": "Order_Item__c_Reference_2__Order_Item__c_NickName"
                },
                "Order__c": "Order__c_NickName",
                "Price__c": "454.34",
                "Product__c": "Product__c_NickName",
                "Qty_L__c": "363799\n",
                "Qty_M__c": "376137\n",
                "Qty_S__c": "407613\n"
                }
                ]
            }`;

            const result = CollectionsApiService.updateLookupReferencesInCollectionApiJson(collectionsApiJson, objectReferenceIdToOrgCreatedRecordIdMap);

            const expectedCollectionsApiJson = `{
                "allOrNone": true,
                "records": [
                {
                "attributes": {
                    "type": "Order_Item__c",
                    "referenceId": "Order_Item__c_Reference_1__Order_Item__c_NickName"
                },
                "Order__c": "001ABC",
                "Price__c": "632.01",
                "Product__c": "002DEF",
                "Qty_L__c": "13077\n",
                "Qty_M__c": "517818\n",
                "Qty_S__c": "294768\n"
                },
                {
                "attributes": {
                    "type": "Order_Item__c",
                    "referenceId": "Order_Item__c_Reference_2__Order_Item__c_NickName"
                },
                "Order__c": "001ABC",
                "Price__c": "454.34",
                "Product__c": "002DEF",
                "Qty_L__c": "363799\n",
                "Qty_M__c": "376137\n",
                "Qty_S__c": "407613\n"
                }
                ]
            }`;
            expect(result.trim()).toBe(expectedCollectionsApiJson.trim());

        });
        
        test('should not modify the JSON if no reference IDs match', () => {

            const collectionsApiJson = '{"records":[{"Id":"noMatch"}]}';
            const objectReferenceIdToOrgCreatedRecordIdMap = {
                ref1: '001ABC',
            };

            const result = CollectionsApiService.updateLookupReferencesInCollectionApiJson(collectionsApiJson, objectReferenceIdToOrgCreatedRecordIdMap);

            expect(result).toBe(collectionsApiJson);

        });

        test('should handle an empty JSON string gracefully', () => {

            const collectionsApiJson = '';
            const objectReferenceIdToOrgCreatedRecordIdMap = {
                ref1: '001ABC',
            };

            const result = CollectionsApiService.updateLookupReferencesInCollectionApiJson(collectionsApiJson, objectReferenceIdToOrgCreatedRecordIdMap);

            expect(result).toBe('');

        });

        test('should handle an empty reference map gracefully', () => {
            const collectionsApiJson = '{"records":[{"Id":"ref1"}]}';
            const objectReferenceIdToOrgCreatedRecordIdMap = {};

            const result = CollectionsApiService.updateLookupReferencesInCollectionApiJson(collectionsApiJson, objectReferenceIdToOrgCreatedRecordIdMap);

            expect(result).toBe(collectionsApiJson);

        });

        test('longer nickname replaced before shorter substring nickname to prevent corruption', () => {

            // "top_account" is a substring of "Account_top_account_1".
            // If the shorter nickname is replaced first it corrupts the longer one.
            // Sorting by length descending ensures the longer value is replaced first.
            const objectReferenceIdToOrgCreatedRecordIdMap = {
                'Account_Reference_1__top_account': '001PARENT',
                'Contact_Reference_1__Contact_top_account': '003CHILD',
            };

            const collectionsApiJson = JSON.stringify({
                allOrNone: true,
                records: [
                    {
                        attributes: { type: 'Contact', referenceId: 'Contact_Reference_1__Contact_top_account' },
                        AccountId: 'top_account',
                        ParentContactId: 'Contact_top_account'
                    }
                ]
            });

            const result = CollectionsApiService.updateLookupReferencesInCollectionApiJson(
                collectionsApiJson, objectReferenceIdToOrgCreatedRecordIdMap
            );

            const parsed = JSON.parse(result);
            expect(parsed.records[0].AccountId).toBe('001PARENT');
            expect(parsed.records[0].ParentContactId).toBe('003CHILD');

        });

    });

    /*
        #622: a snowfakery record has no nickname, so its referenceId is <Object>_Reference_<id> alone, and
        a recipe that copies children per record type block writes the child's lookup as that text.
    */
    describe('updateLookupReferencesInCollectionApiJson with a referenceId that carries no nickname (#622)', () => {

        const objectReferenceIdToOrgCreatedRecordIdMap = {
            'Account_Reference_2': '001SECOND',
            'Account_Reference_21': '001TWENTYFIRST'
        };

        test('a field whose whole value is the referenceId is replaced with the org Id, and no other text is', () => {

            const collectionsApiJson = JSON.stringify({ records: [ {
                attributes: { type: 'Contact', referenceId: 'Contact_Reference_1' },
                AccountId: 'Account_Reference_2',
                Other__c: 'Account_Reference_21',
                Description: 'see Account_Reference_2 for details'
            } ] }, null, 2);

            const parsed = JSON.parse(CollectionsApiService.updateLookupReferencesInCollectionApiJson(collectionsApiJson, objectReferenceIdToOrgCreatedRecordIdMap));

            expect(parsed.records[0].AccountId).toBe('001SECOND');
            expect(parsed.records[0].Other__c).toBe('001TWENTYFIRST');
            expect(parsed.records[0].Description).toBe('see Account_Reference_2 for details');

        });

        test('a record\'s own referenceId and a key equal to it are never replaced', () => {

            const collectionsApiJson = '{"records":[{"attributes":{"type":"Account","referenceId" : "Account_Reference_2"},"Account_Reference_2":"x"}]}';

            const parsed = JSON.parse(CollectionsApiService.updateLookupReferencesInCollectionApiJson(collectionsApiJson, objectReferenceIdToOrgCreatedRecordIdMap));

            expect(parsed.records[0]).toEqual({ attributes: { type: 'Account', referenceId: 'Account_Reference_2' }, Account_Reference_2: 'x' });

        });

        test('a value shaped like a referenceId that was never inserted is left as it is', () => {

            const collectionsApiJson = '{"records":[{"AccountId":"Account_Reference_9","Other__c":"Account_Reference_2"}]}';

            const result = CollectionsApiService.updateLookupReferencesInCollectionApiJson(collectionsApiJson, objectReferenceIdToOrgCreatedRecordIdMap);

            expect(JSON.parse(result)).toEqual({ records: [ { AccountId: 'Account_Reference_9', Other__c: '001SECOND' } ] });

        });

        test('a key that is not a referenceId shape, or an org Id that is not a string, is never used', () => {

            const collectionsApiJson = '{"records":[{"A":"Reference_2","B":"Account_Reference_3"}]}';

            const result = CollectionsApiService.updateLookupReferencesInCollectionApiJson(collectionsApiJson, { 'Reference_2': '001X', 'Account_Reference_3': 7 as unknown as string });

            expect(JSON.parse(result)).toEqual({ records: [ { A: 'Reference_2', B: 'Account_Reference_3' } ] });

        });

    });

    describe('updateLookupReferencesInCollectionApiJson with nested friends nicknames (#46)', () => {

        test('a friend whose nickname contains its parent nickname keeps its own referenceId, and only exact values are replaced', () => {

            const objectReferenceIdToOrgCreatedRecordIdMap = {
                'Account_Reference_1__Account_NickName': '001PARENT'
            };

            const collectionsApiJson = JSON.stringify({
                allOrNone: true,
                records: [
                    {
                        attributes: { type: 'Contact', referenceId: 'Contact_Reference_1__Contact_Account_NickName' },
                        AccountId: 'Account_NickName',
                        Description: 'met at Account_NickName offsite'
                    }
                ]
            }, null, 2);

            const parsed = JSON.parse(CollectionsApiService.updateLookupReferencesInCollectionApiJson(collectionsApiJson, objectReferenceIdToOrgCreatedRecordIdMap));

            expect(parsed.records[0].attributes.referenceId).toBe('Contact_Reference_1__Contact_Account_NickName');
            expect(parsed.records[0].AccountId).toBe('001PARENT');
            expect(parsed.records[0].Description).toBe('met at Account_NickName offsite');

        });

        test('a key equal to a nickname is never replaced', () => {

            const objectReferenceIdToOrgCreatedRecordIdMap = { 'Account_Reference_1__Account_NickName': '001PARENT' };
            const collectionsApiJson = '{"records":[{"Account_NickName" : "Account_NickName"}]}';

            const result = CollectionsApiService.updateLookupReferencesInCollectionApiJson(collectionsApiJson, objectReferenceIdToOrgCreatedRecordIdMap);

            expect(JSON.parse(result)).toEqual({ records: [ { Account_NickName: '001PARENT' } ] });

        });

        test('a grandchild resolves its parent and its top parent once both were inserted', () => {

            const objectReferenceIdToOrgCreatedRecordIdMap = {
                'Account_Reference_1__Account_NickName_1': '001FIRST',
                'Account_Reference_2__Account_NickName_2': '001SECOND',
                'Other__c_Reference_1__Other__c_Account_NickName_1': 'a01FIRST',
                'Other__c_Reference_1__Other__c_Account_NickName_2': 'a01SECOND'
            };

            const collectionsApiJson = JSON.stringify({
                allOrNone: true,
                records: [
                    {
                        attributes: { type: 'OtherChildObject__c', referenceId: 'OtherChildObject__c_Reference_1__OtherChildObject__c_Other__c_Account_NickName_2' },
                        Other__c: 'Other__c_Account_NickName_2',
                        Account__c: 'Account_NickName_2'
                    }
                ]
            });

            const parsed = JSON.parse(CollectionsApiService.updateLookupReferencesInCollectionApiJson(collectionsApiJson, objectReferenceIdToOrgCreatedRecordIdMap));

            expect(parsed.records[0]).toEqual({
                attributes: { type: 'OtherChildObject__c', referenceId: 'OtherChildObject__c_Reference_1__OtherChildObject__c_Other__c_Account_NickName_2' },
                Other__c: 'a01SECOND',
                Account__c: '001SECOND'
            });

        });

    });

    describe('updateCollectionApiJsonContentWithOrgRecordTypeIds', () => {

        function buildCollectionsApiJson(records: Array<Record<string, unknown> | null>): string {
            return JSON.stringify({ allOrNone: true, records }, null, 2);
        }

        function buildRecord(objectApiName: string, fields: Record<string, unknown>): Record<string, unknown> {
            return { attributes: { type: objectApiName, referenceId: `${objectApiName}_Reference_1__nickname` }, ...fields };
        }

        function resolveRecords(collectionsApiJson: string, recordTypeDetailFromTargetOrg: unknown, collectionsApiFileName?: string): Array<Record<string, unknown>> {
            return JSON.parse(CollectionsApiService.updateCollectionApiJsonContentWithOrgRecordTypeIds(collectionsApiJson, recordTypeDetailFromTargetOrg, collectionsApiFileName)).records;
        }

        const businessRecordTypesReturnedShortestFirst = {
            records: [
                { SobjectType: 'Account', DeveloperName: 'Business', Id: '012BUSINESS' },
                { SobjectType: 'Account', DeveloperName: 'Business_Customer', Id: '012BUSINESSCUSTOMER' },
            ],
        };

        beforeEach(() => {
            (vscode.window.showWarningMessage as jest.Mock).mockClear();
        });

        test('replaces each record\'s RecordTypeId with the org Id of its own object\'s record type', () => {

            const collectionsApiJson = buildCollectionsApiJson([
                buildRecord('Account', { RecordTypeId: 'Account.Standard' }),
                buildRecord('Contact', { RecordTypeId: 'Contact.Special' }),
            ]);
            const recordTypeDetailFromTargetOrg = {
                records: [
                    { SobjectType: 'Account', DeveloperName: 'Standard', Id: 'RTID001' },
                    { SobjectType: 'Contact', DeveloperName: 'Special', Id: 'RTID002' },
                ],
            };

            expect(resolveRecords(collectionsApiJson, recordTypeDetailFromTargetOrg).map(record => record.RecordTypeId)).toEqual(['RTID001', 'RTID002']);
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        });

        test('replaces every record that names the same record type', () => {

            const collectionsApiJson = buildCollectionsApiJson([
                buildRecord('Account', { RecordTypeId: 'Account.Standard' }),
                buildRecord('Account', { RecordTypeId: 'Account.Standard' }),
            ]);
            const recordTypeDetailFromTargetOrg = { records: [ { SobjectType: 'Account', DeveloperName: 'Standard', Id: 'RTID001' } ] };

            expect(resolveRecords(collectionsApiJson, recordTypeDetailFromTargetOrg).map(record => record.RecordTypeId)).toEqual(['RTID001', 'RTID001']);

        });

        test('gives a developer name that extends another its own Id, even when the shorter one is returned first', () => {

            const collectionsApiJson = buildCollectionsApiJson([
                buildRecord('Account', { RecordTypeId: 'Account.Business_Customer' }),
                buildRecord('Account', { RecordTypeId: 'Account.Business' }),
            ]);

            expect(resolveRecords(collectionsApiJson, businessRecordTypesReturnedShortestFirst).map(record => record.RecordTypeId)).toEqual(['012BUSINESSCUSTOMER', '012BUSINESS']);

        });

        test('leaves any other field whose value contains a record type identifier unchanged', () => {

            const collectionsApiJson = buildCollectionsApiJson([
                buildRecord('Account', {
                    RecordTypeId: 'Account.Business',
                    Description: 'Migrated from Account.Business last year',
                    Name: 'Account.Business',
                }),
            ]);

            const [ resolvedRecord ] = resolveRecords(collectionsApiJson, businessRecordTypesReturnedShortestFirst);

            expect(resolvedRecord).toEqual({
                attributes: { type: 'Account', referenceId: 'Account_Reference_1__nickname' },
                RecordTypeId: '012BUSINESS',
                Description: 'Migrated from Account.Business last year',
                Name: 'Account.Business',
            });

        });

        test('does not resolve a record type of another object, because matching is per object', () => {

            const collectionsApiJson = buildCollectionsApiJson([
                buildRecord('Account', { RecordTypeId: 'Contact.Special' }),
            ]);
            const recordTypeDetailFromTargetOrg = { records: [ { SobjectType: 'Contact', DeveloperName: 'Special', Id: 'RTID002' } ] };

            const result = CollectionsApiService.updateCollectionApiJsonContentWithOrgRecordTypeIds(collectionsApiJson, recordTypeDetailFromTargetOrg, 'Account.json');

            expect(result).toBe(collectionsApiJson);
            expect(vscode.window.showWarningMessage).toHaveBeenCalledTimes(1);
            expect((vscode.window.showWarningMessage as jest.Mock).mock.calls[0][0]).toContain('Account: "Contact.Special"');

        });

        test('leaves an unmatched RecordTypeId as it is, and warns once per file naming each object and its unmatched developer names', () => {

            const collectionsApiJson = buildCollectionsApiJson([
                buildRecord('Account', { RecordTypeId: 'Account.Missing_One' }),
                buildRecord('Account', { RecordTypeId: 'Account.Missing_One' }),
                buildRecord('Account', { RecordTypeId: 'Account.Missing_Two' }),
                buildRecord('Account', { RecordTypeId: 'Account.Business' }),
                buildRecord('Contact', { RecordTypeId: 'Contact.Missing_Three' }),
            ]);

            const resolvedRecordTypeIds = resolveRecords(collectionsApiJson, businessRecordTypesReturnedShortestFirst, 'Account.json').map(record => record.RecordTypeId);

            expect(resolvedRecordTypeIds).toEqual(['Account.Missing_One', 'Account.Missing_One', 'Account.Missing_Two', '012BUSINESS', 'Contact.Missing_Three']);
            expect(vscode.window.showWarningMessage).toHaveBeenCalledTimes(1);
            const warning: string = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0][0];
            expect(warning).toContain('in Account.json');
            expect(warning).toContain('Account: "Missing_One", "Missing_Two"');
            expect(warning).toContain('Contact: "Missing_Three"');

        });

        test('escapes an unmatched developer name in the warning, so it cannot form a notification link', () => {

            const collectionsApiJson = buildCollectionsApiJson([
                buildRecord('Account', { RecordTypeId: 'Account.[run](command:workbench.action.terminal.sendSequence)' }),
            ]);

            CollectionsApiService.updateCollectionApiJsonContentWithOrgRecordTypeIds(collectionsApiJson, businessRecordTypesReturnedShortestFirst);

            const warning: string = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0][0];
            expect(warning).not.toMatch(/[[\]()]/);

        });

        test('lists at most the maximum number of unmatched developer names per object and counts the rest', () => {

            const maximumNames = CollectionsApiService.maximumUnmatchedRecordTypeNamesInWarning;
            const collectionsApiJson = buildCollectionsApiJson(
                Array.from({ length: maximumNames + 3 }, (_, index) => buildRecord('Account', { RecordTypeId: `Account.Missing_${index}` }))
            );

            CollectionsApiService.updateCollectionApiJsonContentWithOrgRecordTypeIds(collectionsApiJson, businessRecordTypesReturnedShortestFirst);

            const warning: string = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0][0];
            expect(warning).toContain(`"Missing_${maximumNames - 1}" and 3 more`);
            expect(warning).not.toContain(`"Missing_${maximumNames}"`);

        });

        test('passes a RecordTypeId that is not an object-qualified name, such as an Id, through without a warning', () => {

            const collectionsApiJson = buildCollectionsApiJson([
                buildRecord('Account', { RecordTypeId: '012000000000001AAA' }),
            ]);

            expect(CollectionsApiService.updateCollectionApiJsonContentWithOrgRecordTypeIds(collectionsApiJson, businessRecordTypesReturnedShortestFirst)).toBe(collectionsApiJson);
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        });

        test('passes records with no RecordTypeId through unchanged', () => {

            const collectionsApiJson = buildCollectionsApiJson([
                buildRecord('Account', { Name: 'Account.Business' }),
            ]);

            expect(CollectionsApiService.updateCollectionApiJsonContentWithOrgRecordTypeIds(collectionsApiJson, businessRecordTypesReturnedShortestFirst)).toBe(collectionsApiJson);
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        });

        test('passes a record with no object type, or a RecordTypeId that is not text, through unchanged', () => {

            const collectionsApiJson = buildCollectionsApiJson([
                null,
                { RecordTypeId: 'Account.Business' },
                buildRecord('Account', { RecordTypeId: null }),
            ]);

            expect(CollectionsApiService.updateCollectionApiJsonContentWithOrgRecordTypeIds(collectionsApiJson, businessRecordTypesReturnedShortestFirst)).toBe(collectionsApiJson);
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        });

        test('passes JSON with no records array through unchanged', () => {

            const collectionsApiJson = '{"allOrNone":true}';

            expect(CollectionsApiService.updateCollectionApiJsonContentWithOrgRecordTypeIds(collectionsApiJson, businessRecordTypesReturnedShortestFirst)).toBe(collectionsApiJson);

        });

        test('should handle an empty JSON string gracefully', () => {

            expect(CollectionsApiService.updateCollectionApiJsonContentWithOrgRecordTypeIds('', businessRecordTypesReturnedShortestFirst)).toBe('');

        });

        test('should handle an empty record type details object gracefully', () => {

            const collectionsApiJson = buildCollectionsApiJson([
                buildRecord('Account', { RecordTypeId: 'Account.Standard' }),
            ]);

            expect(CollectionsApiService.updateCollectionApiJsonContentWithOrgRecordTypeIds(collectionsApiJson, { records: [] })).toBe(collectionsApiJson);
            expect((vscode.window.showWarningMessage as jest.Mock).mock.calls[0][0]).toContain('Account: "Standard"');

        });

        test('is applied by processAndInsertCollectionFile to the file it inserts, naming that file in the warning', async () => {

            const collectionsApiJson = buildCollectionsApiJson([
                buildRecord('Account', { RecordTypeId: 'Account.Business_Customer', Description: 'Account.Business' }),
                buildRecord('Account', { RecordTypeId: 'Account.Missing' }),
            ]);
            jest.spyOn(VSCodeWorkspaceService, 'getFileContentByPath').mockResolvedValue(collectionsApiJson);
            const makeCollectionsApiCallSpy = jest.spyOn(CollectionsApiService, 'makeCollectionsApiCall').mockResolvedValue([
                { success: true, id: '001A' },
                { success: false, errors: [] },
            ]);
            jest.spyOn(CollectionsApiService, 'appendInsertAttemptsFileWithLatestSobjectResults').mockImplementation(() => undefined);

            await CollectionsApiService.processAndInsertCollectionFile('/dataset/collectionsApi-Account.json',
                                                                        businessRecordTypesReturnedShortestFirst,
                                                                        {},
                                                                        { instanceUrl: 'https://example.my.salesforce.com' },
                                                                        false,
                                                                        { SuccessResults: {}, FailureResults: {} },
                                                                        '/dataset/results.json',
                                                                        undefined);

            const [ sentRecords ] = makeCollectionsApiCallSpy.mock.calls[0];
            expect(sentRecords.records.map((record: Record<string, unknown>) => [record.RecordTypeId, record.Description])).toEqual([
                ['012BUSINESSCUSTOMER', 'Account.Business'],
                ['Account.Missing', undefined],
            ]);
            expect(vscode.window.showWarningMessage).toHaveBeenCalledTimes(1);
            expect((vscode.window.showWarningMessage as jest.Mock).mock.calls[0][0]).toContain('in collectionsApi-Account.json');

        });

        test('ignores org record type rows that are missing a name or an Id', () => {

            const collectionsApiJson = buildCollectionsApiJson([
                buildRecord('Account', { RecordTypeId: 'Account.Standard' }),
            ]);
            const recordTypeDetailFromTargetOrg = {
                records: [
                    null,
                    { SobjectType: 'Account', DeveloperName: 'Standard' },
                    { SobjectType: 'Account', DeveloperName: 'Standard', Id: 'RTID001' },
                ],
            };

            expect(resolveRecords(collectionsApiJson, recordTypeDetailFromTargetOrg).map(record => record.RecordTypeId)).toEqual(['RTID001']);

        });

    });
    
    describe('a record referencing another record in the same file is inserted after it (#188)', () => {

        const accountRecord = (referenceIndex: number, nickname: string, fields: Record<string, unknown> = {}) => ({
            attributes: { type: 'Account', referenceId: `Account_Reference_${referenceIndex}__${nickname}` },
            Name: `Account ${nickname} ${referenceIndex}`,
            ...fields
        });

        const recordNames = (insertRounds: any[][]) => insertRounds.map(insertRound => insertRound.map(record => record.Name));

        test('a file with no same-file reference is one round, in its own order', () => {

            const records = [accountRecord(1, 'Account_NickName'), accountRecord(2, 'Account_NickName', { ParentId: 'Other_NickName' })];

            expect(CollectionsApiService.partitionRecordsIntoInsertRounds(records)).toEqual([records]);

        });

        test('child iterations wait for the parents they name, and each parent iteration may be named', () => {

            const records = [
                accountRecord(1, 'Account_NickName_1'),
                accountRecord(1, 'Account_Account_NickName_1', { ParentId: 'Account_NickName_1' }),
                accountRecord(2, 'Account_NickName_2'),
                accountRecord(1, 'Account_Account_NickName_2', { ParentId: 'Account_NickName_2' })
            ];

            expect(recordNames(CollectionsApiService.partitionRecordsIntoInsertRounds(records))).toEqual([
                ['Account Account_NickName_1 1', 'Account Account_NickName_2 2'],
                ['Account Account_Account_NickName_1 1', 'Account Account_Account_NickName_2 1']
            ]);

        });

        test('a chain takes one round per link, and a reference to a record\'s own nickname is not a wait', () => {

            const records = [
                accountRecord(1, 'Grandchild', { ParentId: 'Child' }),
                accountRecord(1, 'Child', { ParentId: 'Top' }),
                accountRecord(1, 'Top', { ParentId: 'Top' })
            ];

            expect(recordNames(CollectionsApiService.partitionRecordsIntoInsertRounds(records))).toEqual([
                ['Account Top 1'], ['Account Child 1'], ['Account Grandchild 1']
            ]);

        });

        test('records that can never be met (a cycle) go in one last round, as the whole file used to', () => {

            const records = [
                accountRecord(1, 'Top'),
                accountRecord(1, 'Left', { ParentId: 'Right' }),
                accountRecord(1, 'Right', { ParentId: 'Left' })
            ];

            expect(recordNames(CollectionsApiService.partitionRecordsIntoInsertRounds(records))).toEqual([
                ['Account Top 1'], ['Account Left 1', 'Account Right 1']
            ]);

        });

        test('many records sharing one nickname partition in linear time, as one round', () => {

            // snowfakery GIVES EVERY RECORD OF AN OBJECT ONE NICKNAME; COPYING THE HOLDER LIST PER RECORD TOOK 19 s AT 50,000
            const records = Array.from({ length: 50000 }, (_unused, recordIndex) => accountRecord(recordIndex + 1, 'Account_NickName', { OwnerId: 'User_NickName' }));

            const startedAt = Date.now();
            const insertRounds = CollectionsApiService.partitionRecordsIntoInsertRounds(records);

            expect(Date.now() - startedAt).toBeLessThan(2000);
            expect(insertRounds).toEqual([records]);

        });

        test('records with no records array, no reference id or no fields are passed through', () => {

            expect(CollectionsApiService.partitionRecordsIntoInsertRounds(undefined)).toEqual([undefined]);
            expect(CollectionsApiService.partitionRecordsIntoInsertRounds([])).toEqual([[]]);
            expect(CollectionsApiService.partitionRecordsIntoInsertRounds([null, { Name: 'x' }, { attributes: {}, Name: 'y' }])).toEqual([[null, { Name: 'x' }, { attributes: {}, Name: 'y' }]]);

        });

        test('processAndInsertCollectionFile inserts each round and resolves a later round\'s lookups to the Ids the earlier rounds created', async () => {

            const collectionsApiJson = JSON.stringify({
                allOrNone: true,
                records: [
                    accountRecord(1, 'Account_NickName_1'),
                    accountRecord(1, 'Account_Account_NickName_1', { ParentId: 'Account_NickName_1', Other__c: 'Other_NickName' }),
                    accountRecord(2, 'Account_NickName_2'),
                    accountRecord(1, 'Account_Account_NickName_2', { ParentId: 'Account_NickName_2' })
                ]
            });
            jest.spyOn(VSCodeWorkspaceService, 'getFileContentByPath').mockResolvedValue(collectionsApiJson);
            jest.spyOn(CollectionsApiService, 'appendInsertAttemptsFileWithLatestSobjectResults').mockImplementation(() => undefined);
            const makeCollectionsApiCallSpy = jest.spyOn(CollectionsApiService, 'makeCollectionsApiCall')
                .mockResolvedValueOnce([{ success: true, id: '001PARENT1' }, { success: true, id: '001PARENT2' }])
                .mockResolvedValueOnce([{ success: true, id: '001CHILD1' }, { success: true, id: '001CHILD2' }]);
            const referenceIdToOrgId: Record<string, string> = { 'Other__c_Reference_1__Other_NickName': 'a00OTHER' };

            const isInserted = await CollectionsApiService.processAndInsertCollectionFile('/dataset/collectionsApi-Account.json',
                                                                                            { records: [] },
                                                                                            referenceIdToOrgId,
                                                                                            { instanceUrl: 'https://example.my.salesforce.com' },
                                                                                            true,
                                                                                            { SuccessResults: {}, FailureResults: {} },
                                                                                            '/dataset/results.json',
                                                                                            undefined);

            expect(isInserted).toBe(true);
            expect(makeCollectionsApiCallSpy).toHaveBeenCalledTimes(2);
            const [ firstRound, secondRound ] = makeCollectionsApiCallSpy.mock.calls.map(call => call[0].records);
            expect(firstRound.map((record: any) => record.attributes.referenceId)).toEqual(['Account_Reference_1__Account_NickName_1', 'Account_Reference_2__Account_NickName_2']);
            expect(secondRound.map((record: any) => [record.ParentId, record.Other__c])).toEqual([['001PARENT1', 'a00OTHER'], ['001PARENT2', undefined]]);
            expect(makeCollectionsApiCallSpy.mock.calls[1][0].allOrNone).toBe(true);
            expect(referenceIdToOrgId['Account_Reference_1__Account_Account_NickName_2']).toBe('001CHILD2');

        });

        test('an all-or-none failure in a round deletes what was saved and inserts no later round', async () => {

            jest.spyOn(VSCodeWorkspaceService, 'getFileContentByPath').mockResolvedValue(JSON.stringify({
                allOrNone: true,
                records: [accountRecord(1, 'Top'), accountRecord(1, 'Child', { ParentId: 'Top' })]
            }));
            jest.spyOn(CollectionsApiService, 'appendInsertAttemptsFileWithLatestSobjectResults').mockImplementation(() => undefined);
            const deleteSpy = jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockResolvedValue(undefined);
            const makeCollectionsApiCallSpy = jest.spyOn(CollectionsApiService, 'makeCollectionsApiCall').mockResolvedValue([{ success: false, errors: [] }]);

            const isInserted = await CollectionsApiService.processAndInsertCollectionFile('/dataset/collectionsApi-Account.json',
                                                                                            { records: [] },
                                                                                            {},
                                                                                            { instanceUrl: 'https://example.my.salesforce.com' },
                                                                                            true,
                                                                                            { SuccessResults: {}, FailureResults: {} },
                                                                                            '/dataset/results.json',
                                                                                            undefined);

            expect(isInserted).toBe(false);
            expect(makeCollectionsApiCallSpy).toHaveBeenCalledTimes(1);
            expect(deleteSpy).toHaveBeenCalledTimes(1);

        });

    });

    describe('getDataSetChildDirectoriesNameToFilesMap', () => {
            
        test('should return correct mapping of directories to files', async () => {
          
            const datasetDirectoryName = 'testDataset';
            const baseArtifactsFolder = 'artifacts';
            const datasetCollectionsFolder = 'collections';
            
            // Mock configuration service
            jest.spyOn(ConfigurationService, 'getBaseArtifactsFolderName')
                .mockReturnValue(baseArtifactsFolder);
            jest.spyOn(ConfigurationService, 'getDatasetCollectionApiFilesFolderName')
                .mockReturnValue(datasetCollectionsFolder);
        
            // Mock the child directory function
            const expectedResult = {
                'artifacts': ['file1.json', 'file2.json'],
                'collections': ['file3.json', 'file4.json']
            };
            
            jest.spyOn(CollectionsApiService, 'getFilesFromChildDirectoriesBySharedParentDirectory')
                .mockResolvedValue(expectedResult);
        
            // Act
            const result = await CollectionsApiService.getDataSetChildDirectoriesNameToFilesMap(datasetDirectoryName);
        
            // Assert
            expect(result).toEqual(expectedResult);
            expect(ConfigurationService.getBaseArtifactsFolderName).toHaveBeenCalled();
            expect(ConfigurationService.getDatasetCollectionApiFilesFolderName).toHaveBeenCalled();
            expect(CollectionsApiService.getFilesFromChildDirectoriesBySharedParentDirectory)
                .toHaveBeenCalledWith(datasetDirectoryName, [baseArtifactsFolder, datasetCollectionsFolder]);
            
        });
    
        test('should handle empty directory names from configuration', async () => {
          
            const datasetDirectoryName = 'testDataset';
          
            jest.spyOn(ConfigurationService, 'getBaseArtifactsFolderName')
                .mockReturnValue('');
            jest.spyOn(ConfigurationService, 'getDatasetCollectionApiFilesFolderName')
                .mockReturnValue('');
        
            const expectedResult = { '': [] };
            jest.spyOn(CollectionsApiService, 'getFilesFromChildDirectoriesBySharedParentDirectory')
                .mockResolvedValue(expectedResult);
        
            const result = await CollectionsApiService.getDataSetChildDirectoriesNameToFilesMap(datasetDirectoryName);
        
            expect(result).toEqual(expectedResult);

        });

    });

    describe('getFilesFromChildDirectoriesBySharedParentDirectory', () => {

        test('should return correct files for each child directory', async () => {
            
            const parentDir = 'parent';
            const childDirs = ['dir1', 'dir2'];
            
            jest.spyOn(VSCodeWorkspaceService, 'getFilesInDirectory')
                .mockImplementation(async (path) => {
                    return ['file3.json', 'file4.json'];
            });
        
            const parentDirectoryToChildFiles = await CollectionsApiService.getFilesFromChildDirectoriesBySharedParentDirectory(
                parentDir, 
                childDirs
            );

            const directory1ChildFiles = parentDirectoryToChildFiles["dir1"];
            expect(directory1ChildFiles.length).toEqual(2);
         
        });
    
    });


    describe('makeCollectionsApiCall', () => {

        test('given mocked Connection instance and mocked insert funtcion and success results, should return expected sobject results list', async () => {   
            
            const mockSobjectInsertResults:any = MockCollectionsApiService.getMockCombinedSuccessAndFailureCollectionResults();
            const doesntMatterObjectNameToUpsert = 'Account';
            const mockedCollectionsApiDetail = MockCollectionsApiService.getFakeCollectionApiDetail();
            const mockedConnection = MockCollectionsApiService.getMockedSalesforceCoreConnection();

            jest.spyOn(CollectionsApiService, 'insertCollectionsApiCallout').mockReturnValue(Promise.resolve(mockSobjectInsertResults as any));
            const allOrNoneSelection = true;
            const actualMockedResults = await CollectionsApiService.makeCollectionsApiCall(
                mockedCollectionsApiDetail,
                mockedConnection,
                allOrNoneSelection,
                doesntMatterObjectNameToUpsert
            );
    
            expect(actualMockedResults).toEqual(mockSobjectInsertResults);
            
        });

    });

    describe('insertCollectionsApiCallout', () => {

        test('given mocked salesforce core insert call with expected mocked insert funtcion and success results, should return expected sobject results list', async () => {   
            
            const doesntMatterObjectNameToUpsert = 'Account';
            const mockedCollectionsApiDetail = MockCollectionsApiService.getFakeCollectionApiDetail();
            
            const mockSobjectInsertResults:any = MockCollectionsApiService.getMockCombinedSuccessAndFailureCollectionResults();
            const mockedConnection = MockCollectionsApiService.getMockedSalesforceCoreConnection();
    
            // Create mock implementation for chained connectoin funtions and apply the mock implementation to `sobject()`
            const implementation = () => ({
                insert: jest.fn().mockResolvedValue(
                    mockSobjectInsertResults 
                )
            } as any);   
            mockedConnection.sobject.mockImplementation(implementation);
            const mockedSobjectInsertChainedCommand = (mockedConnection.sobject('nomatter').insert as jest.Mock);
            mockedSobjectInsertChainedCommand.mockResolvedValue(mockSobjectInsertResults);
              
            const allOrNoneSelection = true;
            const mockedRecords = mockedCollectionsApiDetail.records;
            const result = await CollectionsApiService.insertCollectionsApiCallout(
                mockedRecords,
                mockedConnection,
                allOrNoneSelection,
                doesntMatterObjectNameToUpsert
            );
    
            expect(result).toEqual(mockSobjectInsertResults);
            
        });

        test('given more records than one Collections API request takes, should refuse before anything is sent (#725)', async () => {

            const mockedConnection = MockCollectionsApiService.getMockedSalesforceCoreConnection();
            const insert = jest.fn();
            mockedConnection.sobject.mockImplementation(() => ({ insert: insert } as any));
            const tooManyRecords = Array.from({ length: CollectionsApiService.collectionsApiRecordBatchSizeLimit + 1 }, () => ({ attributes: { type: 'Contact' } }));

            await expect(CollectionsApiService.insertCollectionsApiCallout(tooManyRecords, mockedConnection, false, 'Contact'))
                .rejects.toThrow('One insert request carries at most 200 records, and 201 were given.');
            expect(insert).not.toHaveBeenCalled();

        });

    });

    describe('deleteCollectionsApiCallout', () => {

        test('given Ids of one object, should delete them in one request and return the org\'s answer (#725)', async () => {

            const mockedConnection = MockCollectionsApiService.getMockedSalesforceCoreConnection();
            const deleteAnswer = [{ id: '003000000000000001', success: true, errors: [] }];
            const destroy = jest.fn().mockResolvedValue(deleteAnswer);
            mockedConnection.sobject.mockImplementation(() => ({ delete: destroy } as any));

            const result = await CollectionsApiService.deleteCollectionsApiCallout(['003000000000000001'], mockedConnection, 'Contact');

            expect(mockedConnection.sobject).toHaveBeenCalledWith('Contact');
            expect(destroy).toHaveBeenCalledWith(['003000000000000001']);
            expect(result).toEqual(deleteAnswer);

        });

        test('given more Ids than one Collections API request takes, should refuse before anything is sent (#725)', async () => {

            const mockedConnection = MockCollectionsApiService.getMockedSalesforceCoreConnection();
            const destroy = jest.fn();
            mockedConnection.sobject.mockImplementation(() => ({ delete: destroy } as any));
            const tooManyRecordIds = Array.from({ length: CollectionsApiService.collectionsApiRecordBatchSizeLimit + 1 }, (_value, recordIndex) => `003${String(recordIndex).padStart(15, '0')}`);

            await expect(CollectionsApiService.deleteCollectionsApiCallout(tooManyRecordIds, mockedConnection, 'Contact'))
                .rejects.toThrow('One delete request carries at most 200 records, and 201 were given.');
            expect(destroy).not.toHaveBeenCalled();

        });

    });

    describe('deletePreviouslySavedRecords', () => {

        test('given mocked Connection instance and mocked insert funtcion and success results, should return expected sobject results list', async () => {   
            
            const mockedConnection = MockCollectionsApiService.getMockedSalesforceCoreConnection();
            const mockedDeleteResult = [
                {
                    "id": "0015g00000Xy2LmAA",
                    "status": "SUCCESS",
                    "errors": []
                }
            ];
            const mockInsertAttemptResults = MockCollectionsApiService.getMockedInsertAttemptFileJsonContent();

            jest.spyOn(VSCodeWorkspaceService, 'getFileContentByPath').mockReturnValue(Promise.resolve(mockInsertAttemptResults));

            const mockDeleteCallout = jest.spyOn(CollectionsApiService, 'deleteCollectionsApiCallout').mockReturnValue(Promise.resolve(mockedDeleteResult as any));
            const fakeFullPathToInsertAttemptResultsFile = 'fake/path';
            await CollectionsApiService.deletePreviouslySavedRecords(
                fakeFullPathToInsertAttemptResultsFile,
                mockedConnection
            );

            const expectedIdsToDeleteFromMockedSuccessResults = [
                '001DK000017d3k5YAA'
            ];
            expect(mockDeleteCallout).toHaveBeenCalled();
            expect(mockDeleteCallout).toHaveBeenCalledWith(
                expectedIdsToDeleteFromMockedSuccessResults,
                mockedConnection,
                'Account'
            );
            
        });

    });


    describe('createCollectionsApiFile', () => {

        test('should create a collections API file with the correct content', () => {
            
            const mockCollectionsApiFormattedRecords = [
                {
                    attributes: {
                        type: 'Account',
                        referenceId: 'Account_Reference_1'
                    },
                    name: 'Test Account'
                },
                {
                    attributes: {
                        type: 'Account',
                        referenceId: 'Account_Reference_2'
                    },
                    name: 'Test Account 2'
                },
            ];

            const expectedObjectName = 'Account';
            const mockUniqueTimeStampedFakeDataSetsFolderName = '/mock/workspace/treecipe/FakeDataSets/dataset-2024-11-25T16-24-15';

            jest.spyOn(fs, 'writeFileSync').mockReturnValue();
            
            CollectionsApiService.createCollectionsApiFile(
                expectedObjectName,
                mockCollectionsApiFormattedRecords,
                mockUniqueTimeStampedFakeDataSetsFolderName
            );

            const expectedFileName = `collectionsApi-${expectedObjectName}.json`;
            const expectedFullPathWithFileName = `${mockUniqueTimeStampedFakeDataSetsFolderName}/${expectedFileName}`;

            const jsonMockCollectionsApiFormattedRecords = JSON.stringify(mockCollectionsApiFormattedRecords, null, 2);
            expect(fs.writeFileSync).toHaveBeenCalledWith(
                expectedFullPathWithFileName,
                jsonMockCollectionsApiFormattedRecords
            );

        });

    });

    describe('buildCollectionsApiFileNameBySobjectName', () => {

        test('should build the correct collections API file name based on the selected recipe file name', () => {
            
            const expectedObjectName = 'Account';
            const expectedFileName = `collectionsApi-${expectedObjectName}.json`;

            const actualBuiltFileName = CollectionsApiService.buildCollectionsApiFileNameBySobjectName(expectedObjectName);
            expect(actualBuiltFileName).toBe(expectedFileName);

        });
        
    });
    
});

describe('the one data set insert, shared by Insert Data Set by Directory and the Recipe Cockpit (#255)', () => {

    let datasetFolderPath: string;
    let isCancelled: boolean;
    let progressReport: jest.Mock;

    const record = (objectApiName: string, referenceIndex: number, nickname: string, fields: Record<string, unknown> = {}) => ({
        attributes: { type: objectApiName, referenceId: `${objectApiName}_Reference_${referenceIndex}__${nickname}` },
        Name: `${objectApiName} ${nickname} ${referenceIndex}`,
        ...fields
    });

    // A DATA SET FOLDER AS RUN FAKER WRITES IT: THE WRAPPER COPY IN BaseArtifactFiles, ONE COLLECTIONS API FILE PER OBJECT
    const writeDataSetFolder = (recordsByObject: Record<string, unknown[]>, levelsByObject: Record<string, number>) => {
        fs.mkdirSync(path.join(datasetFolderPath, 'BaseArtifactFiles'), { recursive: true });
        fs.mkdirSync(path.join(datasetFolderPath, 'DatasetFilesForCollectionsApi'), { recursive: true });
        fs.writeFileSync(path.join(datasetFolderPath, 'BaseArtifactFiles', 'originalTreecipeWrapper-2026-10-07T12-00-00.json'), JSON.stringify({
            ObjectToObjectInfoMap: Object.fromEntries(Object.entries(levelsByObject).map(([objectApiName, level]) => [objectApiName, { RelationshipDetail: { level: level } }]))
        }));
        Object.entries(recordsByObject).forEach(([objectApiName, records]) => {
            fs.writeFileSync(path.join(datasetFolderPath, 'DatasetFilesForCollectionsApi', `collectionsApi-${objectApiName}.json`), JSON.stringify({ allOrNone: true, records: records }));
        });
    };

    // EACH INSERT ANSWERS SUCCESS PER RECORD WITH AN Id NAMED BY ITS OBJECT AND ORDER, UNLESS A TEST SAYS OTHERWISE
    const buildConnection = (insertAnswer?: (objectApiName: string, records: any[]) => unknown) => {
        const insertedBatches: Array<{ objectApiName: string; records: any[]; options: unknown }> = [];
        const deleteMock = jest.fn().mockResolvedValue([]);
        const connection = {
            instanceUrl: 'https://qa.my.salesforce.com',
            insertedBatches,
            deleteMock,
            sobject: jest.fn().mockImplementation((objectApiName: string) => ({
                insert: jest.fn().mockImplementation(async (records: any[], options: unknown) => {
                    insertedBatches.push({ objectApiName, records, options });
                    return insertAnswer
                        ? insertAnswer(objectApiName, records)
                        : records.map((_record, recordIndex) => ({ id: `${objectApiName}-${insertedBatches.length}-${recordIndex}`, success: true, errors: [] }));
                }),
                delete: deleteMock
            }))
        };
        return connection;
    };

    beforeEach(() => {
        datasetFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-dataset-insert-'));
        isCancelled = false;
        progressReport = jest.fn();
        jest.spyOn(VSCodeWorkspaceService, 'getNowIsoDateTimestamp').mockReturnValue('2026-10-07T12-00-00');
        jest.spyOn(VSCodeWorkspaceService, 'getFileContentByPath').mockImplementation(async (filePath: string) => fs.readFileSync(filePath, 'utf8'));
        (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, task: Function) => task(
            { report: progressReport },
            { get isCancellationRequested() { return isCancelled; }, onCancellationRequested: jest.fn() }
        ));
        (vscode.window.showWarningMessage as jest.Mock).mockClear();
        (vscode.window.showInformationMessage as jest.Mock).mockClear();
        (vscode.window.showErrorMessage as jest.Mock).mockReset();
        // THE DATA SET IS INSIDE THE WORKSPACE, AS A REAL ONE IS: WHAT LETS A FAILURE OFFER ITS RESULTS FILE
        (vscode.workspace as any).workspaceFolders = [{ uri: { fsPath: datasetFolderPath } }];
    });

    afterEach(() => {
        (vscode.workspace as any).workspaceFolders = undefined;
        fs.rmSync(datasetFolderPath, { recursive: true, force: true });
    });

    describe('insertDataSetFolderIntoOrg', () => {

        test('maps the folder, reads the org\'s record type Ids for every object of the wrapper, and inserts with the options it was given', async () => {

            writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')] }, { Account: 0, Contact: 1 });
            const connection = buildConnection();
            const recordTypeDetail = { records: [{ Id: '012000000000001AAA', DeveloperName: 'Business', SobjectType: 'Account' }] };
            const recordTypeSpy = jest.spyOn(RecordTypeService, 'getRecordTypeIdsByConnection').mockResolvedValue(recordTypeDetail);
            const insertResult = { outcome: 'completed' as const, isRolledBack: false, resultsFilePath: '/results.json', savedRecordCount: 1, failedRecordCount: 0 };
            const upsertSpy = jest.spyOn(CollectionsApiService, 'upsertDataSetToSelectedOrg').mockResolvedValue(insertResult);
            const prepareRecords = jest.fn((_objectApiName: string, records: unknown[]) => records);

            const answered = await CollectionsApiService.insertDataSetFolderIntoOrg(datasetFolderPath, connection as any, false, { prepareRecords });

            expect(answered).toBe(insertResult);
            expect(recordTypeSpy).toHaveBeenCalledWith(connection, ['Account', 'Contact']);
            expect(upsertSpy).toHaveBeenCalledTimes(1);
            const [folderPath, childFoldersToFiles, passedRecordTypeDetail, passedConnection, allOrNone, insertOptions] = upsertSpy.mock.calls[0];
            expect(folderPath).toBe(datasetFolderPath);
            expect(childFoldersToFiles).toEqual({
                BaseArtifactFiles: [path.join(datasetFolderPath, 'BaseArtifactFiles', 'originalTreecipeWrapper-2026-10-07T12-00-00.json')],
                DatasetFilesForCollectionsApi: [path.join(datasetFolderPath, 'DatasetFilesForCollectionsApi', 'collectionsApi-Account.json')]
            });
            expect(passedRecordTypeDetail).toBe(recordTypeDetail);
            expect(passedConnection).toBe(connection);
            expect(allOrNone).toBe(false);
            // THE CALLER'S PREPARER RUNS INSIDE THE ONE THAT LEAVES OUT NON-CREATEABLE FIELDS (#685)
            expect(insertOptions).toEqual({ prepareRecords: expect.any(Function) });
            const accountRecords = [record('Account', 1, 'Account_NickName')];
            insertOptions.prepareRecords('Account', accountRecords, {});
            expect(prepareRecords).toHaveBeenCalledWith('Account', accountRecords, {});

        });

        describe('leaves out the fields Salesforce fills itself, and only those (#685)', () => {

            const ORG_USERNAME = 'qa@example.com.sandbox';
            type DescribeFieldAnswer = { createable: boolean; calculated?: boolean; autoNumber?: boolean };
            const describeAnswerFor = (objectApiName: string, fieldAnswers: Record<string, DescribeFieldAnswer>) => ({
                name: objectApiName,
                label: objectApiName,
                createable: true,
                updateable: true,
                fields: Object.entries(fieldAnswers).map(([fieldName, fieldAnswer]) => ({ name: fieldName, label: fieldName, type: 'string', ...fieldAnswer }))
            });
            const describingConnection = (fieldAnswers: Record<string, DescribeFieldAnswer>, username?: string) => ({
                ...( username ? { getUsername: () => username } : {} ),
                describe: jest.fn(async (objectApiName: string) => describeAnswerFor(objectApiName, fieldAnswers))
            });

            beforeEach(() => SalesforceOrgService.clearDescribeCache());

            test('removes them from every record, after which the caller\'s preparer sees the records, and warns once naming each', async () => {

                writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')] }, { Account: 0 });
                const connection = { ...buildConnection(), ...describingConnection({ Name: { createable: true }, Formula__c: { createable: false, calculated: true } }) };
                jest.spyOn(RecordTypeService, 'getRecordTypeIdsByConnection').mockResolvedValue({ records: [] });
                const upsertSpy = jest.spyOn(CollectionsApiService, 'upsertDataSetToSelectedOrg').mockImplementation(async (_folder, _files, _types, _connection, _allOrNone, insertOptions) => {
                    insertOptions.prepareRecords('Account', [{ attributes: { type: 'Account', referenceId: 'Account_Reference_1' }, Name: 'Acme', formula__c: '12.00' }], {});
                    return { outcome: 'completed' as const, isRolledBack: false, resultsFilePath: '/results.json', savedRecordCount: 1, failedRecordCount: 0 };
                });
                const prepareRecords = jest.fn((_objectApiName: string, records: unknown[]) => records);
                const warningSpy = jest.spyOn(vscode.window, 'showWarningMessage');

                await CollectionsApiService.insertDataSetFolderIntoOrg(datasetFolderPath, connection as any, false, { prepareRecords, orgUsername: ORG_USERNAME });

                expect(upsertSpy).toHaveBeenCalledTimes(1);
                expect(vscode.window.withProgress).toHaveBeenCalledWith(expect.objectContaining({ title: 'Checking which fields the target org fills itself...' }), expect.any(Function));
                expect(prepareRecords).toHaveBeenCalledWith('Account', [{ attributes: { type: 'Account', referenceId: 'Account_Reference_1' }, Name: 'Acme' }], {});
                expect(warningSpy).toHaveBeenCalledTimes(1);
                expect(warningSpy.mock.calls[0][0]).toContain('Account.formula__c');

            });

            test.each([
                ['a calculated (formula or roll-up) field', { createable: false, calculated: true }, true],
                ['an auto number field', { createable: false, autoNumber: true }, true],
                ['a field only the user\'s permissions block, which keeps the org\'s own error and its triage', { createable: false }, false],
                ['a createable field', { createable: true }, false]
            ])('%s: removed=%s', async (unusedCase, fieldAnswer, isRemoved) => {

                const salesforceFilled = await CollectionsApiService.readSalesforceFilledFieldApiNamesByObject(describingConnection({ Some_Field__c: fieldAnswer }) as any, ['Gizmo__c'], ORG_USERNAME);

                expect(salesforceFilled.get('gizmo__c').has('some_field__c')).toBe(isRemoved);

            });

            test('a standard field ReadOnlyFields lists is removed even when the describe does not call it calculated', async () => {

                const salesforceFilled = await CollectionsApiService.readSalesforceFilledFieldApiNamesByObject(describingConnection({ ExpectedRevenue: { createable: false }, Amount: { createable: true } }) as any, ['Opportunity'], ORG_USERNAME);

                expect([...salesforceFilled.get('opportunity')]).toEqual(['expectedrevenue']);

            });

            test('describes with the connection\'s own username, before any username the caller passed', async () => {

                const describeSpy = jest.spyOn(SalesforceOrgService, 'describeObjects');
                const connection = describingConnection({ Formula__c: { createable: false, calculated: true } }, 'connection-user@example.com');

                await CollectionsApiService.readSalesforceFilledFieldApiNamesByObject(connection as any, ['Account'], 'other-org-user@example.com');
                await CollectionsApiService.readSalesforceFilledFieldApiNamesByObject(describingConnection({ Formula__c: { createable: false, calculated: true } }) as any, ['Account'], ORG_USERNAME);

                expect(describeSpy.mock.calls.map(describeCall => describeCall[0])).toEqual(['connection-user@example.com', ORG_USERNAME]);

            });

            test('returns a record with nothing to remove as the same object, and passes a non-object record through', () => {

                const removedObjectFields = new Set<string>();
                const untouchedRecord = { attributes: { type: 'Account' }, Name: 'Acme' };
                const records: unknown[] = [null, 'not a record', untouchedRecord, { attributes: { type: 'Account' }, Formula__c: '1' }];

                const insertableRecords = CollectionsApiService.removeSalesforceFilledFields('Account', records, new Map([['account', new Set(['formula__c'])]]), removedObjectFields);

                expect(insertableRecords).toEqual([null, 'not a record', untouchedRecord, { attributes: { type: 'Account' } }]);
                expect(insertableRecords[2]).toBe(untouchedRecord);
                expect([...removedObjectFields]).toEqual(['Account.Formula__c']);

            });

            test('never removes attributes, and leaves an object it could not describe, or with nothing to remove, as it was', () => {

                const removedObjectFields = new Set<string>();
                const salesforceFilled = new Map([['account', new Set(['attributes', 'formula__c'])], ['lead', new Set<string>()]]);
                const contactRecords = [{ attributes: { type: 'Contact' }, Formula__c: '1' }];
                const leadRecords = [{ attributes: { type: 'Lead' }, Formula__c: '1' }];

                expect(CollectionsApiService.removeSalesforceFilledFields('Account', [{ attributes: { type: 'Account' }, Formula__c: '1' }], salesforceFilled, removedObjectFields)).toEqual([{ attributes: { type: 'Account' } }]);
                expect(CollectionsApiService.removeSalesforceFilledFields('Contact', contactRecords, salesforceFilled, removedObjectFields)).toBe(contactRecords);
                expect(CollectionsApiService.removeSalesforceFilledFields('Lead', leadRecords, salesforceFilled, removedObjectFields)).toBe(leadRecords);

            });

            test('the warning names each removed field once, sorted and escaped, and lists at most 20 before "and N more"', () => {

                const warningSpy = jest.spyOn(vscode.window, 'showWarningMessage');
                const manyFields = new Set(Array.from({ length: 22 }, (unusedValue, fieldIndex) => `Gizmo__c.Field_${String(fieldIndex).padStart(2, '0')}__c`));

                CollectionsApiService.warnOfRemovedSalesforceFilledFields(new Set(['Opportunity.IsWon', 'Account.[x](command:evil)', 'Opportunity.ExpectedRevenue']));
                CollectionsApiService.warnOfRemovedSalesforceFilledFields(manyFields);
                CollectionsApiService.warnOfRemovedSalesforceFilledFields(new Set());

                expect(warningSpy).toHaveBeenCalledTimes(2);
                const [firstWarning] = warningSpy.mock.calls[0];
                expect(firstWarning).not.toContain('[x](command:evil)');
                expect(firstWarning.indexOf('Opportunity.ExpectedRevenue')).toBeLessThan(firstWarning.indexOf('Opportunity.IsWon'));
                expect(warningSpy.mock.calls[1][0]).toContain('Gizmo__c.Field_19__c and 2 more.');
                expect(warningSpy.mock.calls[1][0]).not.toContain('Gizmo__c.Field_20__c');

            });

            test('with no username at all, or a describe that fails, removes nothing and lets the insert run', async () => {

                const failingConnection = { describe: jest.fn().mockRejectedValue(new Error('describe down')) };

                expect((await CollectionsApiService.readSalesforceFilledFieldApiNamesByObject(failingConnection as any, ['Account'], undefined)).size).toBe(0);
                expect((await CollectionsApiService.readSalesforceFilledFieldApiNamesByObject(failingConnection as any, ['Account'], ORG_USERNAME)).size).toBe(0);

            });

        });

        test('given a data set in a domain home, writes its results and summary there and nothing under the root home (#853)', async () => {

            const workspaceRoot = datasetFolderPath;
            const rootHomeFolderPath = path.join(workspaceRoot, 'treecipe');
            fs.mkdirSync(rootHomeFolderPath);
            datasetFolderPath = path.join(workspaceRoot, 'domains', 'sales', 'treecipe', 'FakeDataSets', 'dataset-sales');

            try {

                writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')] }, { Account: 0 });
                jest.spyOn(RecordTypeService, 'getRecordTypeIdsByConnection').mockResolvedValue({ records: [] });

                const insertResult = await CollectionsApiService.insertDataSetFolderIntoOrg(datasetFolderPath, buildConnection() as any, true);

                const insertAttemptFolderPath = path.dirname(insertResult.resultsFilePath);
                expect(path.dirname(insertAttemptFolderPath)).toBe(path.join(datasetFolderPath, 'InsertAttempts'));
                expect(fs.readdirSync(insertAttemptFolderPath)).toEqual([expect.stringMatching(/^insertAttemptResults-/), expect.stringMatching(/^insertAttemptSummary-/)]);
                expect(fs.readdirSync(rootHomeFolderPath)).toEqual([]);

            } finally {
                datasetFolderPath = workspaceRoot;
            }

        });

        test('defaults to no options, and inserts end to end parents first', async () => {

            writeDataSetFolder({
                Contact: [record('Contact', 1, 'Contact_NickName', { AccountId: 'Account_NickName' })],
                Account: [record('Account', 1, 'Account_NickName')]
            }, { Contact: 1, Account: 0 });
            const connection = buildConnection();
            jest.spyOn(RecordTypeService, 'getRecordTypeIdsByConnection').mockResolvedValue({ records: [] });

            const insertResult = await CollectionsApiService.insertDataSetFolderIntoOrg(datasetFolderPath, connection as any, true);

            expect(connection.insertedBatches.map(insertedBatch => insertedBatch.objectApiName)).toEqual(['Account', 'Contact']);
            expect(connection.insertedBatches[1].records[0].AccountId).toBe('Account-1-0');
            expect(insertResult).toMatchObject({ outcome: 'completed', savedRecordCount: 2, failedRecordCount: 0 });

        });

    });

    describe('upsertDataSetToSelectedOrg', () => {

        const insertFolder = async (connection: ReturnType<typeof buildConnection>, allOrNone: boolean, prepareRecords?: any) => CollectionsApiService.upsertDataSetToSelectedOrg(
            datasetFolderPath,
            await CollectionsApiService.getDataSetChildDirectoriesNameToFilesMap(datasetFolderPath),
            { records: [] },
            connection as any,
            allOrNone,
            prepareRecords ? { prepareRecords } : undefined
        );

        test('answers completed with what was saved and the results file it wrote', async () => {

            writeDataSetFolder({
                Account: [record('Account', 1, 'Account_NickName'), record('Account', 2, 'Account_NickName_2')],
                Contact: [record('Contact', 1, 'Contact_NickName', { AccountId: 'Account_NickName' })]
            }, { Account: 0, Contact: 1 });
            const connection = buildConnection();

            const insertResult = await insertFolder(connection, true);

            expect(insertResult).toEqual({
                outcome: 'completed',
                isRolledBack: false,
                resultsFilePath: path.join(datasetFolderPath, 'InsertAttempts', 'insertAttempt-2026-10-07T12-00-00', 'insertAttemptResults-2026-10-07T12-00-00.json'),
                savedRecordCount: 3,
                failedRecordCount: 0
            });
            expect(fs.existsSync(insertResult.resultsFilePath)).toBe(true);
            expect(connection.insertedBatches.map(insertedBatch => insertedBatch.options)).toEqual([{ allowRecursive: false, allOrNone: true }, { allowRecursive: false, allOrNone: true }]);
            expect(vscode.window.showInformationMessage).toHaveBeenCalledWith('All files processed.');
            expect(progressReport).toHaveBeenCalledWith({ message: 'Processing file 1 of 2: collectionsApi-Account.json', increment: 50 });
            expect(progressReport).toHaveBeenCalledWith({ message: 'Inserting Contact: round 1 of 1' });

        });

        // A NOTIFICATION RENDERS [label](command:…) AS A LINK THAT RUNS THE COMMAND, AND THE FILE NAME ARRIVES WITH THE REPOSITORY
        test('given a data set file named as a command link, its progress shows no link', async () => {

            writeDataSetFolder({ '[Fix](command:evil)': [record('Account', 1, 'Account_NickName')] }, { Account: 0 });

            await insertFolder(buildConnection(), false);

            const progressMessages = progressReport.mock.calls.map(([progress]) => progress.message);
            expect(progressMessages).toEqual([expect.stringContaining('Processing file'), expect.stringContaining('Inserting')]);
            progressMessages.forEach(progressMessage => expect(progressMessage).not.toContain('[Fix](command:evil)'));

        });

        describe('the attempt summary the Recipe Cockpit\'s data set row reads (#469)', () => {

            const readSummary = () => DatasetInsertAttemptService.parseSummary(fs.readFileSync(
                path.join(datasetFolderPath, 'InsertAttempts', 'insertAttempt-2026-10-07T12-00-00', 'insertAttemptSummary-2026-10-07T12-00-00.json'), 'utf8'));

            test('records a completed insert, its counts and the org it was given, beside the results file', async () => {

                writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')] }, { Account: 0 });

                await CollectionsApiService.upsertDataSetToSelectedOrg(datasetFolderPath, await CollectionsApiService.getDataSetChildDirectoriesNameToFilesMap(datasetFolderPath),
                    { records: [] }, buildConnection() as any, true, { orgUsername: 'qa@example.com', orgAlias: 'qa' });

                expect(readSummary()).toMatchObject({ outcome: 'completed', isRolledBack: false, isAllOrNone: true, savedRecordCount: 1, failedRecordCount: 0, orgUsername: 'qa@example.com', orgAlias: 'qa' });
                expect(DatasetInsertAttemptService.readLatestAttempt(datasetFolderPath).lastInsert).toMatchObject({ status: 'succeeded', orgLabel: 'qa' });

            });

            test('records a cancel as cancelled, though the results file still lists the records it deleted', async () => {

                writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')], Contact: [record('Contact', 1, 'Contact_NickName')] }, { Account: 0, Contact: 1 });
                const connection = buildConnection((objectApiName, records) => {
                    isCancelled = true;
                    return records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] }));
                });
                jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockResolvedValue(undefined);

                await insertFolder(connection, false);

                expect(readSummary()).toMatchObject({ outcome: 'cancelled', isRolledBack: true, isAllOrNone: false, savedRecordCount: 0, orgUsername: null });
                expect(DatasetInsertAttemptService.readLatestAttempt(datasetFolderPath).lastInsert.status).toBe('cancelled');

            });

            test('records an all-or-none failure as rolled back, which the row reads as failed', async () => {

                writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')], Contact: [record('Contact', 1, 'Contact_NickName')] }, { Account: 0, Contact: 1 });
                const connection = buildConnection((objectApiName, records) => objectApiName === 'Contact'
                    ? records.map(() => ({ success: false, errors: [{ statusCode: 'REQUIRED_FIELD_MISSING', message: 'LastName', fields: ['LastName'] }] }))
                    : records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] })));
                jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockResolvedValue(undefined);

                await insertFolder(connection, true);

                expect(readSummary()).toMatchObject({ outcome: 'stopped', isRolledBack: true, isAllOrNone: true, savedRecordCount: 0, failedRecordCount: 1 });
                expect(DatasetInsertAttemptService.readLatestAttempt(datasetFolderPath).lastInsert.status).toBe('failed');

            });

            test('still records an insert whose rollback threw, as interrupted, so the row never reads it as one from before summaries', async () => {

                writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')], Contact: [record('Contact', 1, 'Contact_NickName')] }, { Account: 0, Contact: 1 });
                const connection = buildConnection((objectApiName, records) => objectApiName === 'Contact'
                    ? records.map(() => ({ success: false, errors: [{ statusCode: 'REQUIRED_FIELD_MISSING', message: 'LastName', fields: ['LastName'] }] }))
                    : records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] })));
                jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockRejectedValue(new Error('Error deleting records for Account: INVALID_SESSION_ID'));

                await expect(insertFolder(connection, true)).rejects.toThrow('INVALID_SESSION_ID');

                expect(readSummary()).toMatchObject({ outcome: 'stopped', isRolledBack: false, savedRecordCount: 1, failedRecordCount: 1, isInterrupted: true });
                expect(DatasetInsertAttemptService.readLatestAttempt(datasetFolderPath).lastInsert).toMatchObject({ status: 'partial', isInterrupted: true });

            });

            test('records a stop without all-or-none that kept earlier records as partial', async () => {

                writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')], Contact: [record('Contact', 1, 'Contact_NickName')] }, { Account: 0, Contact: 1 });
                const connection = buildConnection((objectApiName, records) => {
                    if ( objectApiName === 'Contact' ) {
                        throw new Error('INVALID_SESSION_ID');
                    }
                    return records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] }));
                });

                await insertFolder(connection, false);

                expect(readSummary()).toMatchObject({ outcome: 'stopped', isRolledBack: false, savedRecordCount: 1, failedRecordCount: 0 });
                expect(DatasetInsertAttemptService.readLatestAttempt(datasetFolderPath).lastInsert.status).toBe('partial');

            });

        });

        test('hands each file\'s records to prepareRecords with every Id this insert created so far', async () => {

            writeDataSetFolder({
                Account: [record('Account', 1, 'Account_NickName')],
                Contact: [record('Contact', 1, 'Contact_NickName', { AccountId: 'Account_NickName', OwnerId: '### TODO' })]
            }, { Account: 0, Contact: 1 });
            const connection = buildConnection();
            const createdIdsSeen: Array<Record<string, string>> = [];
            const prepareRecords = jest.fn((objectApiName: string, records: any[], createdRecordIdsByReferenceId: Readonly<Record<string, string>>) => {
                createdIdsSeen.push({ ...createdRecordIdsByReferenceId });
                return objectApiName === 'Contact' ? records.map(contact => { const { OwnerId, ...kept } = contact; return { ...kept, OwnerId: '005000000000001AAA' }; }) : records;
            });

            await insertFolder(connection, false, prepareRecords);

            expect(prepareRecords.mock.calls.map(call => call[0])).toEqual(['Account', 'Contact']);
            expect(createdIdsSeen).toEqual([{}, { 'Account_Reference_1__Account_NickName': 'Account-1-0' }]);
            // THE LOOKUP TO AN EARLIER FILE IS ALREADY AN Id WHEN prepareRecords SEES IT
            expect(prepareRecords.mock.calls[1][1][0].AccountId).toBe('Account-1-0');
            expect(connection.insertedBatches[1].records[0].OwnerId).toBe('005000000000001AAA');

        });

        test('a cancel rolls back what was saved through deletePreviouslySavedRecords and answers cancelled', async () => {

            writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')], Contact: [record('Contact', 1, 'Contact_NickName')] }, { Account: 0, Contact: 1 });
            const connection = buildConnection((objectApiName, records) => {
                isCancelled = true;
                return records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] }));
            });
            const deleteSpy = jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockResolvedValue(undefined);

            const insertResult = await insertFolder(connection, false);

            expect(connection.insertedBatches.map(insertedBatch => insertedBatch.objectApiName)).toEqual(['Account']);
            expect(deleteSpy).toHaveBeenCalledWith(insertResult.resultsFilePath, connection);
            expect(insertResult).toMatchObject({ outcome: 'cancelled', savedRecordCount: 0, failedRecordCount: 0 });
            expect(vscode.window.showWarningMessage).toHaveBeenCalledWith('Import cancelled by user. Deleting any previously saved records...');
            expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();

        });

        test('a cancel before anything was saved deletes nothing, since there is no results file', async () => {

            writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')] }, { Account: 0 });
            isCancelled = true;
            const connection = buildConnection();
            const deleteSpy = jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockResolvedValue(undefined);

            const insertResult = await insertFolder(connection, false);

            expect(connection.insertedBatches).toEqual([]);
            expect(deleteSpy).not.toHaveBeenCalled();
            expect(insertResult.outcome).toBe('cancelled');

        });

        test('a cancel between two rounds of one file rolls back too', async () => {

            writeDataSetFolder({ Account: [record('Account', 1, 'Top'), record('Account', 1, 'Child', { ParentId: 'Top' })] }, { Account: 0 });
            const connection = buildConnection((objectApiName, records) => {
                isCancelled = true;
                return records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] }));
            });
            const deleteSpy = jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockResolvedValue(undefined);

            const insertResult = await insertFolder(connection, false);

            expect(connection.insertedBatches).toHaveLength(1);
            expect(deleteSpy).toHaveBeenCalledTimes(1);
            expect(insertResult.outcome).toBe('cancelled');

        });

        test('an all-or-none failure stops at that file, rolled back, and answers stopped with what failed', async () => {

            writeDataSetFolder({
                Account: [record('Account', 1, 'Account_NickName')],
                Contact: [record('Contact', 1, 'Contact_NickName')],
                Opportunity: [record('Opportunity', 1, 'Opportunity_NickName')]
            }, { Account: 0, Contact: 1, Opportunity: 2 });
            const connection = buildConnection((objectApiName, records) => objectApiName === 'Contact'
                ? records.map(() => ({ success: false, errors: [{ statusCode: 'REQUIRED_FIELD_MISSING', message: 'LastName' }] }))
                : records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] })));
            const deleteSpy = jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockResolvedValue(undefined);

            const insertResult = await insertFolder(connection, true);

            expect(connection.insertedBatches.map(insertedBatch => insertedBatch.objectApiName)).toEqual(['Account', 'Contact']);
            expect(deleteSpy).toHaveBeenCalledTimes(1);
            expect(insertResult).toMatchObject({ outcome: 'stopped', savedRecordCount: 0, failedRecordCount: 1 });
            // RED, NOT YELLOW, WITH THE BUTTON THAT OPENS WHAT THE ORG ANSWERED (#310)
            expect((vscode.window.showErrorMessage as jest.Mock).mock.calls).toEqual([[
                'Failed to process collectionsApi-Contact.json: 1 record failed, and every record this insert had saved was deleted, because all-or-none was chosen.',
                INSERT_VIEW_ERRORS_LABEL
            ]]);
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
            expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();

        });

        // #375: THE CARD'S FAILURE NOTIFICATION NAMES THE FIRST FILE THAT FAILED, AND ROUTES "Open Troubleshooting" BY ITS FIRST ERROR
        describe('the first file that failed (#375)', () => {

            const contactFilePath = () => path.join(datasetFolderPath, 'DatasetFilesForCollectionsApi', 'collectionsApi-Contact.json');
            const accountFilePath = () => path.join(datasetFolderPath, 'DatasetFilesForCollectionsApi', 'collectionsApi-Account.json');

            test('names the file an all-or-none failure stopped at, and its first error that is not a rollback answer', async () => {

                writeDataSetFolder({
                    Account: [record('Account', 1, 'Account_NickName')],
                    Contact: [record('Contact', 1, 'Contact_NickName'), record('Contact', 2, 'Contact_NickName_2')]
                }, { Account: 0, Contact: 1 });
                const connection = buildConnection((objectApiName, records) => objectApiName === 'Contact'
                    ? [
                        { success: false, errors: [{ statusCode: 'ALL_OR_NONE_OPERATION_ROLLED_BACK', message: 'rolled back', fields: [] }] },
                        { success: false, errors: [{ statusCode: 'INVALID_FIELD_FOR_INSERT_UPDATE', message: 'no access', fields: ['Secret__c'] }] }
                    ]
                    : records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] })));
                jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockResolvedValue(undefined);

                const insertResult = await insertFolder(connection, true);

                expect(insertResult).toMatchObject({ outcome: 'stopped', failedFilePath: contactFilePath(), firstFailure: { statusCode: 'INVALID_FIELD_FOR_INSERT_UPDATE', fields: ['Secret__c'] } });

            });

            test('without all-or-none, names the FIRST file a record failed in, though the insert goes on and a later file fails too', async () => {

                writeDataSetFolder({
                    Account: [record('Account', 1, 'Account_NickName'), record('Account', 2, 'Account_NickName_2')],
                    Contact: [record('Contact', 1, 'Contact_NickName')]
                }, { Account: 0, Contact: 1 });
                const connection = buildConnection((objectApiName, records) => records.map((_record, recordIndex) => objectApiName === 'Contact' || recordIndex === 1
                    ? { success: false, errors: [{ statusCode: objectApiName === 'Contact' ? 'REQUIRED_FIELD_MISSING' : 'FIELD_CUSTOM_VALIDATION_EXCEPTION', message: 'rejected', fields: [] }] }
                    : { id: `${objectApiName}-${recordIndex}`, success: true, errors: [] }));

                const insertResult = await insertFolder(connection, false);

                expect(insertResult).toMatchObject({ outcome: 'completed', failedRecordCount: 2, failedFilePath: accountFilePath(), firstFailure: { statusCode: 'FIELD_CUSTOM_VALIDATION_EXCEPTION', fields: [] } });

            });

            test('names the file whose request threw, with the request failure as its error', async () => {

                writeDataSetFolder({
                    Account: [record('Account', 1, 'Account_NickName')],
                    Contact: [record('Contact', 1, 'Contact_NickName')]
                }, { Account: 0, Contact: 1 });
                const connection = buildConnection((objectApiName, records) => {
                    if ( objectApiName === 'Contact' ) {
                        throw new Error('socket closed');
                    }
                    return records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] }));
                });

                const insertResult = await insertFolder(connection, false);

                expect(insertResult).toMatchObject({ outcome: 'stopped', failedFilePath: contactFilePath(), firstFailure: { statusCode: INSERT_REQUEST_FAILED_STATUS_CODE, fields: [] } });

            });

            test('names nothing when every record was saved', async () => {

                writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')] }, { Account: 0 });

                const insertResult = await insertFolder(buildConnection(), false);

                expect(insertResult).not.toHaveProperty('failedFilePath');
                expect(insertResult).not.toHaveProperty('firstFailure');

            });

        });

        const throwOnContact = () => buildConnection((objectApiName, records) => {
            if ( objectApiName === 'Contact' ) {
                throw new Error('INVALID_SESSION_ID: Session expired');
            }
            return records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] }));
        });
        const writeThreeFiles = () => writeDataSetFolder({
            Account: [record('Account', 1, 'Account_NickName')],
            Contact: [record('Contact', 1, 'Contact_NickName')],
            Opportunity: [record('Opportunity', 1, 'Opportunity_NickName')]
        }, { Account: 0, Contact: 1, Opportunity: 2 });

        test('a request that throws under all-or-none stops there, rolls back what was saved, and never answers completed (#259 review)', async () => {

            writeThreeFiles();
            const connection = throwOnContact();
            const deleteSpy = jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockResolvedValue(undefined);

            const insertResult = await insertFolder(connection, true);

            // THE CONTACT REQUEST WAS SENT AND THREW; NOTHING AFTER IT IS SENT
            expect(connection.insertedBatches.map(insertedBatch => insertedBatch.objectApiName)).toEqual(['Account', 'Contact']);
            expect(deleteSpy).toHaveBeenCalledTimes(1);
            expect(insertResult).toMatchObject({ outcome: 'stopped', isRolledBack: true, savedRecordCount: 0, failedRecordCount: 0, requestFailureDetail: 'collectionsApi-Contact.json failed: Error importing records: Error: INVALID_SESSION_ID: Session expired' });
            // THE ERROR IS SHOWN ONCE THE ROLLBACK IT DESCRIBES HAS RUN
            expect(deleteSpy.mock.invocationCallOrder[0]).toBeLessThan((vscode.window.showErrorMessage as jest.Mock).mock.invocationCallOrder[0]);
            expect((vscode.window.showErrorMessage as jest.Mock).mock.calls).toEqual([[
                RecipeYamlScalar.escapeForNotification('Failed to process collectionsApi-Contact.json: Error importing records: Error: INVALID_SESSION_ID: Session expired — every record this insert had saved was deleted, because all-or-none was chosen.'),
                INSERT_VIEW_ERRORS_LABEL
            ]]);
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
            expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();

        });

        test('a request that throws records the error in the results file, even when it is the first file and nothing was written yet (#310)', async () => {

            writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')] }, { Account: 0 });
            const connection = buildConnection(() => { throw new Error('REQUEST_LIMIT_EXCEEDED: TotalRequests Limit exceeded.'); });

            const insertResult = await insertFolder(connection, false);

            expect(insertResult).toMatchObject({ outcome: 'stopped', savedRecordCount: 0, failedRecordCount: 0 });
            expect(JSON.parse(fs.readFileSync(insertResult.resultsFilePath, 'utf8'))).toEqual({
                SuccessResults: {},
                FailureResults: {
                    Account: [{
                        success: false,
                        fileName: 'collectionsApi-Account.json',
                        errors: [{ statusCode: 'REQUEST_FAILED', message: 'Error importing records: Error: REQUEST_LIMIT_EXCEEDED: TotalRequests Limit exceeded.', fields: [] }]
                    }]
                }
            });
            expect((vscode.window.showErrorMessage as jest.Mock).mock.calls[0][1]).toBe(INSERT_VIEW_ERRORS_LABEL);

        });

        test('View errors opens the results file, and only while it is still in the workspace (#310)', async () => {

            writeThreeFiles();
            const openFileSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);
            const missingSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
            (vscode.window.showErrorMessage as jest.Mock).mockResolvedValue(INSERT_VIEW_ERRORS_LABEL);

            const insertResult = await insertFolder(throwOnContact(), false);
            await new Promise(resolve => setImmediate(resolve));

            expect(openFileSpy).toHaveBeenCalledWith(insertResult.resultsFilePath);
            expect(missingSpy).not.toHaveBeenCalled();

            openFileSpy.mockClear();
            await VSCodeWorkspaceService.openWorkspaceResultFile(insertResult.resultsFilePath, os.tmpdir() + '-elsewhere', INSERT_RESULTS_FILE_MISSING_TEXT);
            fs.rmSync(insertResult.resultsFilePath);
            await VSCodeWorkspaceService.openWorkspaceResultFile(insertResult.resultsFilePath, datasetFolderPath, INSERT_RESULTS_FILE_MISSING_TEXT);

            expect(openFileSpy).not.toHaveBeenCalled();
            expect(missingSpy.mock.calls).toEqual([[INSERT_RESULTS_FILE_MISSING_TEXT], [INSERT_RESULTS_FILE_MISSING_TEXT]]);

        });

        test('still shows the error, without a button and without throwing, when the results file cannot be written (#310)', async () => {

            writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')] }, { Account: 0 });
            jest.spyOn(CollectionsApiService, 'appendInsertAttemptsFileWithLatestSobjectResults').mockImplementation(() => { throw new Error('EROFS: read-only file system'); });
            const connection = buildConnection(() => { throw new Error('Socket hang up'); });

            const insertResult = await insertFolder(connection, false);

            expect(insertResult.outcome).toBe('stopped');
            expect((vscode.window.showErrorMessage as jest.Mock).mock.calls).toEqual([['Failed to process collectionsApi-Account.json: Error importing records: Error: Socket hang up']]);

        });

        test('offers no button outside a workspace, since there is no workspace to check the file against', async () => {

            (vscode.workspace as any).workspaceFolders = undefined;
            writeThreeFiles();

            await insertFolder(throwOnContact(), false);

            expect((vscode.window.showErrorMessage as jest.Mock).mock.calls).toHaveLength(1);
            expect((vscode.window.showErrorMessage as jest.Mock).mock.calls[0]).toHaveLength(1);

        });

        test('still rolls back under all-or-none when recording the error throws, as an object named constructor makes it (#312 review)', async () => {

            writeDataSetFolder({
                Account: [record('Account', 1, 'Account_NickName')],
                constructor: [record('constructor', 1, 'Constructor_NickName')]
            }, { Account: 0, constructor: 1 });
            const connection = buildConnection((objectApiName, records) => {
                if ( objectApiName === 'constructor' ) {
                    throw new Error('NOT_FOUND: The requested resource does not exist');
                }
                return records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] }));
            });
            const deleteSpy = jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockResolvedValue(undefined);

            const insertResult = await insertFolder(connection, true);

            expect(deleteSpy).toHaveBeenCalledTimes(1);
            expect(insertResult).toMatchObject({ outcome: 'stopped', isRolledBack: true, savedRecordCount: 0 });
            expect(vscode.window.showErrorMessage).toHaveBeenCalledTimes(1);

        });

        test('escapes the error text, so a link in it cannot run a command', async () => {

            writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')] }, { Account: 0 });
            const connection = buildConnection(() => { throw new Error('see [here](command:workbench.action.terminal.new)'); });

            await insertFolder(connection, false);

            const shownText: string = (vscode.window.showErrorMessage as jest.Mock).mock.calls[0][0];
            expect(shownText).not.toContain('[here](command:');
            expect(shownText).toBe(RecipeYamlScalar.escapeForNotification('Failed to process collectionsApi-Account.json: Error importing records: Error: see [here](command:workbench.action.terminal.new)'));

        });

        test('counts every failed record of the stopping file, and says nothing was deleted when nothing was', async () => {

            writeThreeFiles();
            jest.spyOn(CollectionsApiService, 'processAndInsertCollectionFile').mockImplementation(async (collectionsApiFilePath: string, _recordTypes, _createdIds, _connection, _allOrNone, allResults: Record<string, Record<string, any[]>>) => {
                if ( !collectionsApiFilePath.endsWith('collectionsApi-Contact.json') ) {
                    return true;
                }
                allResults.FailureResults.Contact = [{ success: false, errors: [{ statusCode: 'REQUIRED_FIELD_MISSING', message: 'LastName' }] }, { success: false, errors: [{ statusCode: 'REQUIRED_FIELD_MISSING', message: 'LastName' }] }];
                return false;
            });

            const insertResult = await insertFolder(buildConnection(), false);

            expect(insertResult).toMatchObject({ outcome: 'stopped', isRolledBack: false, failedRecordCount: 2 });
            expect((vscode.window.showErrorMessage as jest.Mock).mock.calls[0][0]).toBe('Failed to process collectionsApi-Contact.json: 2 records failed.');

        });

        test('names a thrown value that is not an Error by its own text', async () => {

            writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName')] }, { Account: 0 });
            jest.spyOn(CollectionsApiService, 'processAndInsertCollectionFile').mockRejectedValue('socket closed');

            const insertResult = await insertFolder(buildConnection(), false);

            expect(insertResult.requestFailureDetail).toBe('collectionsApi-Account.json failed: socket closed');
            expect((vscode.window.showErrorMessage as jest.Mock).mock.calls[0][0]).toBe('Failed to process collectionsApi-Account.json: socket closed');

        });

        test.each([
            ['null', null],
            ['an answer with no errors', { success: false }],
            ['errors that are not a list', { success: false, errors: 'bad', fileName: 'collectionsApi-Account.json' }],
            ['a null error entry', { success: false, errors: [null], fileName: 'collectionsApi-Account.json' }],
            ['an org rejection, which names no file', { success: false, errors: [{ statusCode: 'REQUEST_FAILED', message: 'x' }] }]
        ])('isRequestFailureResult is false for %s', (_label, objectResult) => {

            expect(CollectionsApiService.isRequestFailureResult(objectResult)).toBe(false);

        });

        test('shows nothing of its own when the caller reports how the insert ended (#310)', async () => {

            writeThreeFiles();

            const insertResult = await CollectionsApiService.upsertDataSetToSelectedOrg(
                datasetFolderPath,
                await CollectionsApiService.getDataSetChildDirectoriesNameToFilesMap(datasetFolderPath),
                { records: [] },
                throwOnContact() as any,
                true,
                { isFailureReportedByCaller: true }
            );

            expect(insertResult.outcome).toBe('stopped');
            expect(fs.existsSync(insertResult.resultsFilePath)).toBe(true);
            expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        });

        test('a request that throws without all-or-none stops there and keeps what was saved, saying so', async () => {

            writeThreeFiles();
            const connection = throwOnContact();
            const deleteSpy = jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockResolvedValue(undefined);

            const insertResult = await insertFolder(connection, false);

            expect(connection.insertedBatches.map(insertedBatch => insertedBatch.objectApiName)).toEqual(['Account', 'Contact']);
            expect(deleteSpy).not.toHaveBeenCalled();
            expect(insertResult).toMatchObject({ outcome: 'stopped', isRolledBack: false, savedRecordCount: 1 });

        });

        test('an all-or-none failure seen together with a cancel is rolled back once, not twice', async () => {

            writeThreeFiles();
            const connection = buildConnection((objectApiName, records) => {
                if ( objectApiName === 'Contact' ) {
                    isCancelled = true;
                    return records.map(() => ({ success: false, errors: [{ statusCode: 'REQUIRED_FIELD_MISSING', message: 'LastName' }] }));
                }
                return records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] }));
            });
            const deleteSpy = jest.spyOn(CollectionsApiService, 'deletePreviouslySavedRecords').mockResolvedValue(undefined);

            const insertResult = await insertFolder(connection, true);

            expect(deleteSpy).toHaveBeenCalledTimes(1);
            expect(insertResult).toMatchObject({ outcome: 'stopped', isRolledBack: true });
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalledWith('Import cancelled by user. Deleting any previously saved records...');

        });

        test('without all-or-none, keeps going past a rejected record and counts it', async () => {

            writeDataSetFolder({ Account: [record('Account', 1, 'Account_NickName'), record('Account', 2, 'Account_NickName')] }, { Account: 0 });
            const connection = buildConnection(() => [{ id: '001A', success: true, errors: [] }, { success: false, errors: [{ message: 'bad' }] }]);

            const insertResult = await insertFolder(connection, false);

            expect(insertResult).toMatchObject({ outcome: 'completed', savedRecordCount: 1, failedRecordCount: 1 });

        });

    });

    describe('processAndInsertCollectionFile', () => {

        const insertFile = async (records: unknown[], connection: ReturnType<typeof buildConnection>, prepareRecords?: any, createdIds: Record<string, string> = {}) => {
            writeDataSetFolder({ Account: records }, { Account: 0 });
            fs.mkdirSync(path.join(datasetFolderPath, 'InsertAttempts'), { recursive: true });
            return CollectionsApiService.processAndInsertCollectionFile(
                path.join(datasetFolderPath, 'DatasetFilesForCollectionsApi', 'collectionsApi-Account.json'),
                { records: [] },
                createdIds,
                connection,
                false,
                { SuccessResults: {}, FailureResults: {} },
                path.join(datasetFolderPath, 'InsertAttempts', 'results.json'),
                { get isCancellationRequested() { return isCancelled; } } as any,
                { report: progressReport },
                prepareRecords
            );
        };

        test('reports each round through the progress it was handed', async () => {

            const connection = buildConnection();

            const isInserted = await insertFile([record('Account', 1, 'Top'), record('Account', 1, 'Child', { ParentId: 'Top' })], connection);

            expect(isInserted).toBe(true);
            expect(progressReport.mock.calls.map(call => call[0])).toEqual([
                { message: 'Inserting Account: round 1 of 2' },
                { message: 'Inserting Account: round 2 of 2' }
            ]);
            expect(connection.insertedBatches[1].records[0].ParentId).toBe('Account-1-0');

        });

        test('applies prepareRecords, with the created-Ids map, before the records are split into rounds', async () => {

            const connection = buildConnection();
            const createdIds = { 'Contact_Reference_1__Contact_NickName': '003000000000001AAA' };
            // THE PREPARER WIRES A SAME-FILE LOOKUP THE FILE DID NOT HAVE, SO THE FILE NEEDS TWO ROUNDS
            const prepareRecords = jest.fn((_objectApiName: string, records: any[], _createdRecordIdsByReferenceId: Readonly<Record<string, string>>) => [records[0], { ...records[1], ParentId: 'Top' }]);

            await insertFile([record('Account', 1, 'Top'), record('Account', 1, 'Child')], connection, prepareRecords, createdIds);

            expect(prepareRecords).toHaveBeenCalledTimes(1);
            expect(prepareRecords.mock.calls[0][0]).toBe('Account');
            expect(prepareRecords.mock.calls[0][2]).toBe(createdIds);
            expect(connection.insertedBatches.map(insertedBatch => insertedBatch.records.map((insertedRecord: any) => insertedRecord.Name))).toEqual([['Account Top 1'], ['Account Child 1']]);
            expect(progressReport).toHaveBeenCalledWith({ message: 'Inserting Account: round 2 of 2' });

        });

        test('answers false, sending no further request, when the token is cancelled between rounds', async () => {

            const connection = buildConnection((objectApiName, records) => {
                isCancelled = true;
                return records.map((_record, recordIndex) => ({ id: `${objectApiName}-${recordIndex}`, success: true, errors: [] }));
            });

            const isInserted = await insertFile([record('Account', 1, 'Top'), record('Account', 1, 'Child', { ParentId: 'Top' })], connection);

            expect(isInserted).toBe(false);
            expect(connection.insertedBatches).toHaveLength(1);
            expect(progressReport).toHaveBeenCalledTimes(1);

        });

        test('sends a 300-record file in 200-record requests', async () => {

            const connection = buildConnection();
            const records = Array.from({ length: 300 }, (_unused, recordIndex) => record('Account', recordIndex + 1, 'Account_NickName'));

            const isInserted = await insertFile(records, connection);

            expect(isInserted).toBe(true);
            expect(connection.insertedBatches.map(insertedBatch => insertedBatch.records.length)).toEqual([200, 100]);
            expect(CollectionsApiService.collectionsApiRecordBatchSizeLimit).toBe(200);
            expect(progressReport).toHaveBeenCalledWith({ message: 'Inserting Account: round 1 of 1' });

        });

    });

});
