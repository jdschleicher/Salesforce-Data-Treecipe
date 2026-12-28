import { Connection, SfError } from "@salesforce/core";
import { ConfigurationService, ISkippedTreecipeConfiguration, ITreecipeHome, ITreecipeHomeResolution } from "../ConfigurationService/ConfigurationService";
import { SfdxProjectService } from "../SfdxProjectService/SfdxProjectService";
import { DirectoryProcessor } from "../DirectoryProcessingService/DirectoryProcessor";
import { SalesforceOrgService } from "../SalesforceOrgService/SalesforceOrgService";
import { VSCodeWorkspaceService } from "../VSCodeWorkspace/VSCodeWorkspaceService";
import { RecordTypeService } from "../RecordTypeService/RecordTypeService";
import { RecipeYamlScalar } from "../RecipeYamlScalar/RecipeYamlScalar";
import { IAuthenticatedOrgDetail } from "../SalesforceCli/SalesforceCli";
import { IInsertFailureError, RecipeCockpitInsertFailureTriage } from "../InsertFailureTriage/RecipeCockpitInsertFailureTriage";
import { DatasetInsertAttemptService } from "../DatasetInsertAttemptService/DatasetInsertAttemptService";
import { ReadOnlyFields } from "../ObjectInfoWrapper/ReadOnlyFields";

import * as vscode from 'vscode';
import * as fs from 'fs';
import path = require('path');

export const INSERT_DATA_SET_ORG_PICKER_PLACEHOLDER = 'Select the Salesforce org the data set will be inserted into -- production orgs are refused (sandbox, scratch and Developer Edition orgs are allowed)';

/*
    How an insert of a data set ended. "completed" went through every file, "cancelled" was stopped
    by the reader and rolled back, and "stopped" stopped at a file that could not be inserted -- an
    all-or-none failure, or a request that threw (a dropped connection, an expired session, a limit).
    isRolledBack says whether what was saved was deleted again: always for a cancel, and for a stop
    under all-or-none. savedRecordCount is what is still in the org.
*/
export type DataSetInsertOutcome = 'completed' | 'cancelled' | 'stopped';

export interface IDataSetInsertResult {
    outcome: DataSetInsertOutcome;
    isRolledBack: boolean;
    resultsFilePath: string;
    savedRecordCount: number;
    failedRecordCount: number;
    // THE FILE AND ERROR OF A REQUEST THAT THREW, FOR A CALLER THAT REPORTS THE OUTCOME ITSELF; UNESCAPED
    requestFailureDetail?: string;
    // THE FIRST GENERATED FILE A RECORD OR A REQUEST FAILED IN, IN INSERT ORDER, AND WHY (#375); UNSET WHEN NOTHING FAILED
    failedFilePath?: string;
    firstFailure?: IInsertFailureError;
}

/*
    One file's records just before they are inserted, after every reference to a record an earlier
    file created was swapped for its Id: what the Recipe Cockpit's tree insert (#255) uses to fill
    or clear the lookups the recipe could not wire. createdRecordIdsByReferenceId is every Id this
    insert has created so far, keyed by the referenceId of the record it was created from.
*/
export type DataSetRecordPreparer = (objectApiName: string, records: unknown[], createdRecordIdsByReferenceId: Readonly<Record<string, string>>) => unknown[];

/*
    isFailureReportedByCaller: the caller shows how the insert ended in its own notification (the
    Recipe Cockpit's tree insert), so a file that stops the insert shows no second one here.
*/
/*
    orgUsername and orgAlias name the org in the attempt's summary (#469), which the Recipe Cockpit's
    data set row is labelled by; the alias is optional.
*/
export interface IDataSetInsertOptions {
    prepareRecords?: DataSetRecordPreparer;
    isFailureReportedByCaller?: boolean;
    orgUsername?: string;
    orgAlias?: string;
}

export const INSERT_VIEW_ERRORS_LABEL = 'View errors';
export const INSERT_RESULTS_FILE_MISSING_TEXT = 'The insert results file no longer exists in this workspace.';
// A FailureResults ENTRY FOR A REQUEST THAT THREW: NOT A RECORD THE ORG REJECTED, SO NEVER COUNTED AS ONE
export const INSERT_REQUEST_FAILED_STATUS_CODE = 'REQUEST_FAILED';

type InsertProgress = vscode.Progress<{ message?: string; increment?: number }>;

interface IListedDataSets {
    dataSetQuickPickItems: vscode.QuickPickItem[];
    // RAW WORKSPACE TEXT: ESCAPED WHERE THE WARNING SHOWS IT
    unreadableFolderReasons: string[];
}

export class CollectionsApiService {

    static readonly insertAttemptsDirectoryName = 'InsertAttempts';

    static readonly collectionsApiRecordBatchSizeLimit = 200;

    static async promptForDataSetObjectsPathVSCodeQuickItems(): Promise<vscode.QuickPickItem | undefined> {

        const workspaceRoot = VSCodeWorkspaceService.getWorkspaceRoot();
        if ( !workspaceRoot ) {
            return undefined;
        }

        // THE STATUS BAR, NOT A NOTIFICATION: THE SEARCH TAKES ABOUT A SECOND ONLY IN A VERY LARGE WORKSPACE
        const { homeResolution, dataSetQuickPickItems, unreadableFolderReasons } = await vscode.window.withProgress(
            { location: vscode.ProgressLocation.Window, title: 'Looking for data sets in this workspace...' },
            async () => {
                const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);
                return { homeResolution, ...await this.listDataSetQuickPickItems(workspaceRoot, homeResolution.homes) };
            }
        );
        this.warnOfDomainHomesNotListed(homeResolution.skippedConfigurations, unreadableFolderReasons);

        if ( dataSetQuickPickItems.length === 0 ) {
            this.reportNoDataSetToInsert(homeResolution);
            return undefined;
        }

        // undefined WHEN THE USER DISMISSED THE PICKER
        return await vscode.window.showQuickPick(
            dataSetQuickPickItems,
            {
                placeHolder: 'Select Data Set directory that contains the expected CollectionsApi JSON files',
                ignoreFocusOut: true
            }
        );

    }

    /*
        The root's treecipe/FakeDataSets is listed whether or not its config was found, because the
        treecipeConfigurationPath setting can keep that config elsewhere. A domain home's folders come
        from discovery (#853), so one that resolves outside the workspace is never offered.
    */
    private static async listDataSetQuickPickItems(workspaceRoot: string, homes: ITreecipeHome[]): Promise<IListedDataSets> {

        const selectedFakerService = ConfigurationService.getSelectedDataFakerServiceConfig();
        const listDataSetsInFolder = async (fakeDataSetsFolderPath: string) => SfdxProjectService.isExistingDirectory(fakeDataSetsFolderPath)
            ? await VSCodeWorkspaceService.getDataSetDirectoryQuickPickItemsByStartingDirectoryPath(fakeDataSetsFolderPath, [], selectedFakerService)
            : [];

        const rootHomeFolderName = ConfigurationService.getDefaultTreecipeConfigurationFolderName();
        const domainHomes = homes.filter(home => home.workspaceRelativeFolderPath !== rootHomeFolderName);
        const rootDataSetItems = await listDataSetsInFolder(`${workspaceRoot}/${ConfigurationService.getFakeDataSetsFolderPath()}`);

        if ( domainHomes.length === 0 ) {
            return { dataSetQuickPickItems: rootDataSetItems, unreadableFolderReasons: [] };
        }

        const isInsideWorkspace = (candidatePath: string) => SfdxProjectService.isPathContainedInWorkspace(path.resolve(candidatePath), path.resolve(workspaceRoot));
        const unreadableFolderReasons: string[] = [];
        const dataSetQuickPickItems = rootDataSetItems.map(dataSetItem => ({ ...dataSetItem, description: rootHomeFolderName }));

        for ( const domainHome of domainHomes ) {

            const fakeDataSetsFolderPath = `${workspaceRoot}/${ConfigurationService.getFakeDataSetsFolderPath(domainHome)}`;
            if ( !isInsideWorkspace(fakeDataSetsFolderPath) ) {
                continue;
            }

            try {
                const homeDataSetItems = await listDataSetsInFolder(fakeDataSetsFolderPath);
                dataSetQuickPickItems.push(...homeDataSetItems
                    .filter(dataSetItem => isInsideWorkspace(dataSetItem.detail))
                    .map(dataSetItem => ({ ...dataSetItem, description: domainHome.workspaceRelativeFolderPath })));
            } catch (error) {
                // ONE HOME'S FOLDER NEVER HIDES THE OTHER HOMES' DATA SETS
                const failureReason = error instanceof Error ? error.message : String(error);
                unreadableFolderReasons.push(`"${ConfigurationService.getFakeDataSetsFolderPath(domainHome)}" could not be read: ${failureReason}. Check the folder's permissions.`);
            }

        }

        return { dataSetQuickPickItems, unreadableFolderReasons };

    }

    // THE ROOT'S DATA SETS ARE LISTED WHATEVER ITS CONFIG HOLDS, SO ONLY A DOMAIN HOME CAN BE MISSING FROM THE PICKER
    private static warnOfDomainHomesNotListed(skippedConfigurations: ISkippedTreecipeConfiguration[], unreadableFolderReasons: string[]): void {

        const rootConfigurationFilePath = `${ConfigurationService.getDefaultTreecipeConfigurationFolderName()}/${ConfigurationService.getTreecipeConfigurationFileName()}`;
        const unlistedHomeReasons = skippedConfigurations
            .filter(skipped => skipped.workspaceRelativeConfigurationFilePath !== rootConfigurationFilePath)
            .map(skipped => skipped.reason)
            .concat(unreadableFolderReasons);

        if ( unlistedHomeReasons.length === 0 ) {
            return;
        }

        const otherHomesText = unlistedHomeReasons.length > 1 ? ` ${unlistedHomeReasons.length - 1} more could not be read either.` : '';
        VSCodeWorkspaceService.showWarningMessage(`The data sets of a Treecipe home are not listed: ${RecipeYamlScalar.escapeForNotification(unlistedHomeReasons[0])}${otherHomesText}`);

    }

    private static reportNoDataSetToInsert(homeResolution: ITreecipeHomeResolution): void {

        if ( homeResolution.homes.length === 0 && homeResolution.skippedConfigurations.length === 0 ) {
            // THROWS THE MISSING-CONFIG ERROR EVERY COMMAND SHARES, UNLESS THE SETTING NAMES A CONFIG KEPT ELSEWHERE
            ConfigurationService.getTreecipeConfigurationDetail();
        }

        const selectedFakerService = RecipeYamlScalar.escapeForNotification(String(ConfigurationService.getSelectedDataFakerServiceConfig()));
        VSCodeWorkspaceService.showWarningMessage(`No ${selectedFakerService} data set was found in this workspace's Treecipe homes, so there is nothing to insert. Run "Run Faker by Recipe" to create one, or "Select Faker Implementation" if yours were made with the other faker service.`);

    }

    /*
        Picked from the authorized orgs that answer their ping rather than typed in, so a dead
        scratch org or a disconnected sandbox is never offered. Production is still listed: the CLI's
        local data cannot tell a Developer Edition org from production, so the insert asks the org
        itself once connected and refuses there. Connect by the USERNAME: an alias is a local nickname
        that could be re-pointed between the pick and the connection.
    */
    static async getExpectedSalesforceOrgToInsertAgainst(): Promise<IAuthenticatedOrgDetail | undefined> {

        return await SalesforceOrgService.promptForAuthorizedOrg(INSERT_DATA_SET_ORG_PICKER_PLACEHOLDER);

    }

    static async promptForAllOrNoneInsertDecision(): Promise<boolean | undefined> {
            
        let allOrNoneItems = this.getAllOrNoneQuickPickItemSelections();
        
        const allOrNoneSelection = await vscode.window.showQuickPick(
            allOrNoneItems,
            {
                placeHolder: 'Select AllOrNone preference:',
                ignoreFocusOut: true
            }
        );

        if (!allOrNoneSelection) {
            // IF NO SELECTION THE USER DIDN'T SELECT OR MOVED AWAY FROM SCREEN
            return undefined; 
        } else {
            const booleanConvertedAllOrNone:boolean = (allOrNoneSelection.detail.toLowerCase() === "true"); 
            return booleanConvertedAllOrNone;
        }

    }

    static getAllOrNoneQuickPickItemSelections() {

        const allOrNoneItems: vscode.QuickPickItem[] = [
            {
                label: 'AllOrNone: TRUE',
                description: 'If true, any insert failure will reset any successful inserts previously made',
                iconPath: new vscode.ThemeIcon('getting-started-item-checked'),
                detail: 'true'
            },
            {
                label: 'AllOrNone: FALSE',
                description: 'If false, all Collection Api calls will be processed and any inserts will be kept',
                iconPath: new vscode.ThemeIcon('getting-started-item-unchecked'),
                detail: 'false'
            }
        ];

        return allOrNoneItems;

    }

    static async getConnectionFromAlias(orgAlias: string) {

        return await SalesforceOrgService.getConnection(orgAlias);

    }

    /*
        Inserts a data set folder's Collections API files, parents first, into the org the connection
        names: the one insert every command uses -- Insert Data Set by Directory and the Recipe
        Cockpit's tree insert (#255) alike. The org's record type Ids replace the developer names the
        recipe wrote, and each file's lookups to records an earlier file created are swapped for
        their Ids. It runs in a cancellable progress notification, reporting each file and each insert
        round; Cancel, or an all-or-none failure, deletes every record this insert saved.
    */
    static async insertDataSetFolderIntoOrg(datasetFolderPath: string,
                                            aliasAuthenticationConnection: Connection,
                                            allOrNoneSelection: boolean,
                                            insertOptions: IDataSetInsertOptions = {}): Promise<IDataSetInsertResult> {

        const datasetChildFoldersToFilesMap = await this.getDataSetChildDirectoriesNameToFilesMap(datasetFolderPath);
        const treecipeObjectWrapperDetail = await this.getTreecipeObjectsWrapperDetailByDataSetDirectoriesToFilesMap(datasetChildFoldersToFilesMap);
        const objectApiNamesToGetRecordTypeInfoFrom = Object.keys(treecipeObjectWrapperDetail.ObjectToObjectInfoMap);
        const recordTypeDetailFromOrg = await RecordTypeService.getRecordTypeIdsByConnection(aliasAuthenticationConnection, objectApiNamesToGetRecordTypeInfoFrom);

        // A FIELD SALESFORCE FILLS ITSELF (A FORMULA, A ROLL-UP, ExpectedRevenue) WOULD FAIL THE RECORD, SO IT IS LEFT OUT (#685)
        const salesforceFilledFieldApiNamesByObject = await vscode.window.withProgress(
            { location: vscode.ProgressLocation.Notification, title: 'Checking which fields the target org fills itself...' },
            () => this.readSalesforceFilledFieldApiNamesByObject(aliasAuthenticationConnection, objectApiNamesToGetRecordTypeInfoFrom, insertOptions.orgUsername)
        ) ?? new Map<string, Set<string>>();
        const removedObjectFields = new Set<string>();
        const callerPrepareRecords = insertOptions.prepareRecords;
        const prepareRecords: DataSetRecordPreparer = (objectApiName, records, createdRecordIdsByReferenceId) => {
            const insertableRecords = this.removeSalesforceFilledFields(objectApiName, records, salesforceFilledFieldApiNamesByObject, removedObjectFields);
            return callerPrepareRecords ? callerPrepareRecords(objectApiName, insertableRecords, createdRecordIdsByReferenceId) : insertableRecords;
        };

        const insertResult = await this.upsertDataSetToSelectedOrg(datasetFolderPath,
                                                datasetChildFoldersToFilesMap,
                                                recordTypeDetailFromOrg,
                                                aliasAuthenticationConnection,
                                                allOrNoneSelection,
                                                { ...insertOptions, prepareRecords });
        this.warnOfRemovedSalesforceFilledFields(removedObjectFields);
        return insertResult;

    }

    static async upsertDataSetToSelectedOrg(selectedDataSetFullDirectoryPath: string,
                                            datasetChildFoldersToFilesMap: Record<string, string[]>, 
                                            recordTypeDetailFromTargetOrg: any,
                                            aliasAuthenticationConnection: Connection,
                                            allOrNoneSelection: boolean,
                                            insertOptions: IDataSetInsertOptions = {}): Promise<IDataSetInsertResult> {

        const collectionsApiFilesDirectoryFolderName = ConfigurationService.getDatasetCollectionApiFilesFolderName();
        let collectionApiFiles = datasetChildFoldersToFilesMap[collectionsApiFilesDirectoryFolderName] ?? [];

        // Get the treecipe wrapper to access relationship levels
        const treecipeObjectWrapperDetail = await this.getTreecipeObjectsWrapperDetailByDataSetDirectoriesToFilesMap(datasetChildFoldersToFilesMap);
        
        // Sort collection API files based on relationship levels from the wrapper
        collectionApiFiles = this.sortCollectionApiFilesByRelationshipLevel(collectionApiFiles, treecipeObjectWrapperDetail);

        const insertStartedAt = new Date();
        const pathToInsertAttemptsDirectory = path.join(selectedDataSetFullDirectoryPath, this.insertAttemptsDirectoryName);
        if (!fs.existsSync(pathToInsertAttemptsDirectory)) {
            fs.mkdirSync(pathToInsertAttemptsDirectory);
        }

        const isoDateTimestamp = VSCodeWorkspaceService.getNowIsoDateTimestamp();                                
        const timestampedInsertAttemptDirectoryFullPath = `${pathToInsertAttemptsDirectory}/insertAttempt-${isoDateTimestamp}`;
        fs.mkdirSync(timestampedInsertAttemptDirectoryFullPath);

        // File and directory prep for capturing Collection Api call results
        const resultsFileName = `insertAttemptResults-${isoDateTimestamp}.json`;
        const fullPathToResultsFile = path.join(timestampedInsertAttemptDirectoryFullPath, resultsFileName);

        const allCollectionApiFilesSobjectResults: Record<string, Record<string, any[]>> = {
            'SuccessResults' : {},
            'FailureResults' : {}
        };
        const objectReferenceIdToOrgCreatedRecordIdMap: Record<string, string> = {};
        const countRecordFailures = (objectResults: any[] | undefined) => (objectResults ?? []).filter(objectResult => !this.isRequestFailureResult(objectResult)).length;
        let outcome: DataSetInsertOutcome = 'completed';
        let isRolledBack = false;
        let requestFailureDetail: string | undefined;
        let failedFilePath: string | undefined;
        let firstFailure: IInsertFailureError | undefined;
        const readObjectFailures = (collectionsApiFilePath: string): any[] => {
            const objectApiName = this.getObjectNameFromCollectionsApiFilePath(collectionsApiFilePath);
            const failureResults = allCollectionApiFilesSobjectResults.FailureResults;
            return Object.prototype.hasOwnProperty.call(failureResults, objectApiName) && Array.isArray(failureResults[objectApiName]) ? failureResults[objectApiName] : [];
        };
        // THE FIRST FILE WHOSE OWN FAILURES GREW, WHETHER IT STOPPED THE INSERT OR NOT: WITHOUT ALL-OR-NONE A REJECTED RECORD DOES NOT STOP IT
        const noteFailedFile = (collectionsApiFilePath: string, priorFailureCount: number) => {
            const objectFailures = readObjectFailures(collectionsApiFilePath);
            if ( failedFilePath !== undefined || objectFailures.length <= priorFailureCount ) {
                return;
            }
            failedFilePath = collectionsApiFilePath;
            firstFailure = RecipeCockpitInsertFailureTriage.readFirstFailure(objectFailures.slice(priorFailureCount));
        };

        const countResults = (resultsByObject: Record<string, any[]> | undefined) => Object.values(resultsByObject ?? {}).reduce((recordCount, objectResults) => recordCount + countRecordFailures(objectResults), 0);

        try {

            await vscode.window.withProgress(
                {
                  location: vscode.ProgressLocation.Notification,
                  title: "Inserting Salesforce Collection API files...",
                  cancellable: true
                },
            
                async (progress, token) => {

                  const totalFiles = collectionApiFiles.length;
                  const rollBackCancelledInsert = async () => {
                      outcome = 'cancelled';
                      isRolledBack = true;
                      vscode.window.showWarningMessage("Import cancelled by user. Deleting any previously saved records...");
                      if ( fs.existsSync(fullPathToResultsFile) ) {
                          await this.deletePreviouslySavedRecords(fullPathToResultsFile, aliasAuthenticationConnection);
                      }
                  };
                  // processAndInsertCollectionFile ROLLS BACK AN ALL-OR-NONE FAILURE ITSELF, SO A CANCEL SEEN AFTER ONE IS NOT A SECOND DELETE
                  const hasAllOrNoneFailure = () => allOrNoneSelection && Object.keys(allCollectionApiFilesSobjectResults.FailureResults).length > 0;
                  const showInsertFailure = (notificationText: string) => {
                      if ( insertOptions.isFailureReportedByCaller ) {
                          return;
                      }
                      const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
                      // THE FILE NAME AND THE ERROR ARE BOTH WORKSPACE OR ORG TEXT, AND A NOTIFICATION RENDERS [label](command:…) AS A LINK
                      VSCodeWorkspaceService.showNotificationWithWorkspaceFile('error', RecipeYamlScalar.escapeForNotification(notificationText), INSERT_VIEW_ERRORS_LABEL,
                          workspaceRoot && fs.existsSync(fullPathToResultsFile) ? fullPathToResultsFile : undefined,
                          workspaceRoot ?? '', INSERT_RESULTS_FILE_MISSING_TEXT);
                  };
          
                  for (let i = 0; i < totalFiles; i++) {

                    if (token.isCancellationRequested) {
                      await rollBackCancelledInsert();
                      return;
                    }
          
                    const collectionsApiFilePath = collectionApiFiles[i];
          
                    // Optional: just the filename (not full path)
                    const fileName = path.basename(collectionsApiFilePath);
                    const priorFailureCount = readObjectFailures(collectionsApiFilePath).length;
          
                    progress.report({
                        message: `Processing file ${i + 1} of ${totalFiles}: ${RecipeYamlScalar.escapeForNotification(fileName)}`,
                        increment: (100 / totalFiles)
                    });
          
                    try {

                        const successResult = await this.processAndInsertCollectionFile(collectionsApiFilePath, 
                                                                recordTypeDetailFromTargetOrg,
                                                                objectReferenceIdToOrgCreatedRecordIdMap,
                                                                aliasAuthenticationConnection,
                                                                allOrNoneSelection,
                                                                allCollectionApiFilesSobjectResults,
                                                                fullPathToResultsFile,
                                                                token,
                                                                progress,
                                                                insertOptions.prepareRecords);

                        noteFailedFile(collectionsApiFilePath, priorFailureCount);

                        if ( !successResult && token.isCancellationRequested && !hasAllOrNoneFailure() ) {
                            await rollBackCancelledInsert();
                            return;
                        }

                        if (!successResult) {
                            outcome = 'stopped';
                            isRolledBack = allOrNoneSelection;
                            const failedCount = countRecordFailures(allCollectionApiFilesSobjectResults.FailureResults[this.getObjectNameFromCollectionsApiFilePath(collectionsApiFilePath)]);
                            showInsertFailure(`Failed to process ${fileName}: ${failedCount} ${failedCount === 1 ? 'record' : 'records'} failed${isRolledBack ? ', and every record this insert had saved was deleted, because all-or-none was chosen' : ''}.`);
                            break;                    
                        }

                    } catch (error) {

                        /*
                            A request that threw saved nothing it could report, so the files after it --
                            whose lookups name its records -- stop here too. Under all-or-none what the
                            earlier files saved is deleted, as an all-or-none failure is.
                        */
                        outcome = 'stopped';
                        const errorMessage = String((error as { message?: unknown })?.message ?? error);
                        requestFailureDetail = `${fileName} failed: ${errorMessage}`;
                        this.recordRequestFailure(allCollectionApiFilesSobjectResults, this.getObjectNameFromCollectionsApiFilePath(collectionsApiFilePath), fileName, errorMessage, fullPathToResultsFile);
                        noteFailedFile(collectionsApiFilePath, priorFailureCount);
                        // A FAILURE THE RESULTS MAP COULD NOT HOLD STILL NAMES ITS FILE
                        failedFilePath ??= collectionsApiFilePath;
                        if ( allOrNoneSelection ) {
                            isRolledBack = true;
                            if ( fs.existsSync(fullPathToResultsFile) ) {
                                await this.deletePreviouslySavedRecords(fullPathToResultsFile, aliasAuthenticationConnection);
                            }
                        }
                        showInsertFailure(`Failed to process ${fileName}: ${errorMessage}${isRolledBack ? ' — every record this insert had saved was deleted, because all-or-none was chosen.' : ''}`);
                        break;

                    }

                  }
          
                  if ( outcome === 'completed' ) {
                      vscode.window.showInformationMessage("All files processed.");
                  }

                }
            );

        } catch (insertError) {

            /*
                A throw here -- a rollback whose delete failed is the usual one -- still leaves a summary
                (#469), marked interrupted: every record SuccessResults lists may still be in the org,
                and the data set row must not read as an insert from before summaries were written.
            */
            DatasetInsertAttemptService.writeSummary(fullPathToResultsFile, DatasetInsertAttemptService.buildSummary(outcome === 'completed' ? 'stopped' : outcome,
                false, allOrNoneSelection, countResults(allCollectionApiFilesSobjectResults.SuccessResults), countResults(allCollectionApiFilesSobjectResults.FailureResults),
                insertOptions.orgUsername, insertOptions.orgAlias, insertStartedAt, new Date(), true));
            throw insertError;

        }

        const savedRecordCount = isRolledBack ? 0 : countResults(allCollectionApiFilesSobjectResults.SuccessResults);
        const failedRecordCount = countResults(allCollectionApiFilesSobjectResults.FailureResults);

        // HOW THE INSERT ENDED, WHICH THE RESULTS FILE CANNOT SAY: A ROLLBACK LEAVES THE DELETED RECORDS UNDER SuccessResults
        DatasetInsertAttemptService.writeSummary(fullPathToResultsFile, DatasetInsertAttemptService.buildSummary(outcome, isRolledBack, allOrNoneSelection,
            savedRecordCount, failedRecordCount, insertOptions.orgUsername, insertOptions.orgAlias, insertStartedAt, new Date()));

        return {
            outcome: outcome,
            isRolledBack: isRolledBack,
            resultsFilePath: fullPathToResultsFile,
            savedRecordCount: savedRecordCount,
            failedRecordCount: failedRecordCount,
            ...(requestFailureDetail === undefined ? {} : { requestFailureDetail }),
            ...(failedFilePath === undefined ? {} : { failedFilePath }),
            ...(firstFailure === undefined ? {} : { firstFailure })
        };

    }

    static async processAndInsertCollectionFile(collectionsApiFilePath,
                                                recordTypeDetailFromTargetOrg,
                                                objectReferenceIdToOrgCreatedRecordIdMap,
                                                aliasAuthenticationConnection,
                                                allOrNoneSelection,
                                                allCollectionApiFilesSobjectResults,
                                                fullPathToResultsFile,
                                                token: vscode.CancellationToken,
                                                progress?: InsertProgress,
                                                prepareRecords?: DataSetRecordPreparer): Promise<boolean> {
    
            let collectionsApiJson = await VSCodeWorkspaceService.getFileContentByPath(collectionsApiFilePath);
            collectionsApiJson = this.updateCollectionApiJsonContentWithOrgRecordTypeIds(collectionsApiJson, recordTypeDetailFromTargetOrg, path.basename(collectionsApiFilePath));
            collectionsApiJson = this.updateLookupReferencesInCollectionApiJson(collectionsApiJson, objectReferenceIdToOrgCreatedRecordIdMap);
            const preparedCollectionsApiDetail = JSON.parse(collectionsApiJson);

            const objectNameForFile = this.getObjectNameFromCollectionsApiFilePath(collectionsApiFilePath);
            if ( prepareRecords && Array.isArray(preparedCollectionsApiDetail.records) ) {
                preparedCollectionsApiDetail.records = prepareRecords(objectNameForFile, preparedCollectionsApiDetail.records, objectReferenceIdToOrgCreatedRecordIdMap);
            }
            const insertRounds = this.partitionRecordsIntoInsertRounds(preparedCollectionsApiDetail.records);
            // THE IDS THIS FILE'S OWN ROUNDS CREATED -- EVERY EARLIER FILE'S REFERENCE WAS ALREADY RESOLVED ABOVE, SO A LATER ROUND IS MATCHED AGAINST THESE ALONE
            const referenceIdToOrgIdCreatedByThisFile: Record<string, string> = {};

            for ( let insertRoundIndex = 0; insertRoundIndex < insertRounds.length; insertRoundIndex++ ) {

                // A CANCEL BETWEEN ROUNDS STOPS BEFORE THE NEXT REQUEST; THE CALLER ROLLS BACK WHAT WAS SAVED
                if ( insertRoundIndex > 0 && token?.isCancellationRequested ) {
                    return false;
                }

                progress?.report({ message: `Inserting ${RecipeYamlScalar.escapeForNotification(objectNameForFile)}: round ${insertRoundIndex + 1} of ${insertRounds.length}` });

                // A LATER ROUND'S LOOKUPS NAME RECORDS OF THIS FILE, WHICH ONLY THE ROUNDS BEFORE IT GAVE AN ID
                const insertRoundDetail = insertRoundIndex === 0
                    ? { ...preparedCollectionsApiDetail, records: insertRounds[insertRoundIndex] }
                    : JSON.parse(this.updateLookupReferencesInCollectionApiJson(JSON.stringify({ ...preparedCollectionsApiDetail, records: insertRounds[insertRoundIndex] }),
                                                                                referenceIdToOrgIdCreatedByThisFile));

                const collectionsApiSobjectResult = await this.makeCollectionsApiCall(insertRoundDetail, 
                                                                                aliasAuthenticationConnection,
                                                                                allOrNoneSelection,
                                                                                objectNameForFile);
                    
                allCollectionApiFilesSobjectResults = this.updateCompleteCollectionApiSobjectResults(allCollectionApiFilesSobjectResults, 
                                                                                                        collectionsApiSobjectResult, 
                                                                                                        objectNameForFile, 
                                                                                                        aliasAuthenticationConnection);

                this.appendInsertAttemptsFileWithLatestSobjectResults(allCollectionApiFilesSobjectResults, fullPathToResultsFile);

                // IF ALLORNONE ARGUMENT SET TO --TRUE-- AND ANY OBJECT KEYS ARE FOUND IN FAILURE RESULTS, DELETE PREVIOUS SAVED RECORDS
                if ( allOrNoneSelection && Object.keys(allCollectionApiFilesSobjectResults.FailureResults).length > 0 ) {
                    await this.deletePreviouslySavedRecords(fullPathToResultsFile, aliasAuthenticationConnection);
                    return false;
                }

                objectReferenceIdToOrgCreatedRecordIdMap = this.updateReferenceIdMapWithCreatedRecords(objectReferenceIdToOrgCreatedRecordIdMap, collectionsApiSobjectResult, insertRoundDetail.records);
                this.updateReferenceIdMapWithCreatedRecords(referenceIdToOrgIdCreatedByThisFile, collectionsApiSobjectResult, insertRoundDetail.records);

            }

            return true;

    
    }

    /*
        A request that threw has no per-record answer, so the results file would otherwise not say
        why the insert stopped -- or not exist at all, when it was the first file. One entry under
        the object's FailureResults records the file and the error. NOTHING here may throw: the
        caller rolls back an all-or-none insert after this, and an object named from a file
        (`collectionsApi-constructor.json`) meets addItemToRecordMap's `in` check on a plain
        object. Anything that fails leaves the file as it was, and the notification without a button.
    */
    static recordRequestFailure(allCollectionApiFilesSobjectResults: Record<string, Record<string, any[]>>,
                                objectApiName: string,
                                fileName: string,
                                errorMessage: string,
                                fullPathToResultsFile: string) {

        const requestFailure = { success: false, fileName: fileName, errors: [{ statusCode: INSERT_REQUEST_FAILED_STATUS_CODE, message: errorMessage, fields: [] as string[] }] };

        try {
            allCollectionApiFilesSobjectResults.FailureResults = this.addItemToRecordMap(allCollectionApiFilesSobjectResults.FailureResults, objectApiName, requestFailure);
            this.appendInsertAttemptsFileWithLatestSobjectResults(allCollectionApiFilesSobjectResults, fullPathToResultsFile);
        } catch {
            // THE NOTIFICATION STILL SHOWS, WITHOUT A BUTTON
        }

    }

    static isRequestFailureResult(objectResult: any): boolean {

        return Array.isArray(objectResult?.errors)
                && objectResult.errors.some((resultError: any) => resultError?.statusCode === INSERT_REQUEST_FAILED_STATUS_CODE)
                && typeof objectResult?.fileName === 'string';

    }

    static updateCompleteCollectionApiSobjectResults(allCollectionApiFilesSobjectResults: Record<string, Record<string, any[]>>, 
                                                        sObjectResults, 
                                                        sobjectApiName,
                                                        aliasAuthenticationConnection: Connection, ) {

        for ( let i = 0; i < sObjectResults.length; i++) {

            const recordResult = sObjectResults[i];
            if ( recordResult.success ) {

                const currentSuccessResultsMap = allCollectionApiFilesSobjectResults["SuccessResults"];
                recordResult.orgRecordLink = `${aliasAuthenticationConnection.instanceUrl}/${recordResult.id}`;
                allCollectionApiFilesSobjectResults["SuccessResults"] = this.addItemToRecordMap(currentSuccessResultsMap, sobjectApiName, recordResult);   

            } else {

                const currentFailureResultsMap = allCollectionApiFilesSobjectResults["FailureResults"];
                allCollectionApiFilesSobjectResults["FailureResults"] = this.addItemToRecordMap(currentFailureResultsMap, sobjectApiName, recordResult);   

            }

        }

        return allCollectionApiFilesSobjectResults;
        
    }

    static appendInsertAttemptsFileWithLatestSobjectResults(allCollectionApiFilesSobjectResults: Record<string, Record<string, any[]>>, fullPathToResultsFile: string) {
       
        const allCollectionApiFilesSobjectResultsJson = JSON.stringify(allCollectionApiFilesSobjectResults, null, 2);
        fs.writeFileSync(fullPathToResultsFile, allCollectionApiFilesSobjectResultsJson);
        
    }

    static async deletePreviouslySavedRecords(fullPathToInsertAttemptResultsFile:string, aliasAuthenticationConnection: Connection) {

        const previousSaveResultsJson = await VSCodeWorkspaceService.getFileContentByPath(fullPathToInsertAttemptResultsFile);

        const saveResultsDetail:Record<string, Record<string, any[]>> = JSON.parse(previousSaveResultsJson);

        const objectToSuccessfulRecordCreationResults = saveResultsDetail["SuccessResults"];

        const collectionsApiRecordBatchSizeLimitPerRestCall = 200;

        // may do something with the batched delete results in the future; just collecting results at the moment
        const deleteSobjectsResults = new Array<any>();

        for (const [objectKey, successfulSavesForObject ] of  Object.entries(objectToSuccessfulRecordCreationResults)) {

            for (let i = 0; i < successfulSavesForObject.length; i += collectionsApiRecordBatchSizeLimitPerRestCall) {
                
                const recordsBatchToUpdate = successfulSavesForObject.slice(i, i + collectionsApiRecordBatchSizeLimitPerRestCall);
                const recordIdsToDelete:string[] = recordsBatchToUpdate.map((savedRecordInBatch) => savedRecordInBatch.id);

                const chunkResults = await this.deleteCollectionsApiCallout(
                    recordIdsToDelete,
                    aliasAuthenticationConnection,
                    objectKey
                );
            
                deleteSobjectsResults.push(...chunkResults);

            }

        }

    }

    // ONE DELETE REQUEST, AT MOST collectionsApiRecordBatchSizeLimit Ids: THE CALLER DECIDES WHAT ONE REQUEST IS (#725). EACH RECORD IS DELETED ON ITS OWN
    static async deleteCollectionsApiCallout(recordIdsToDelete: string[],
                                                aliasAuthenticationConnection: Connection,
                                                sobjectApiNameOfRecordIdsToDelete) {

        if ( recordIdsToDelete.length > this.collectionsApiRecordBatchSizeLimit ) {
            throw new SfError(`One delete request carries at most ${this.collectionsApiRecordBatchSizeLimit} records, and ${recordIdsToDelete.length} were given.`);
        }

        const deleteChunkResults = await aliasAuthenticationConnection
                                    .sobject(sobjectApiNameOfRecordIdsToDelete) 
                                    .delete(recordIdsToDelete)
                                    .catch((err) => {
                                        throw new SfError(`Error deleting records for ${sobjectApiNameOfRecordIdsToDelete}: ${err}`);
                                    });

        return deleteChunkResults;

    }

    static addItemToRecordMap(recordMap: Record<string, any[]>, key: string, item: any) {
       
        if (key in recordMap) {
            recordMap[key].push(item);
        } else {
            recordMap[key] = [item];
        }

        return recordMap;

    }

    static updateReferenceIdMapWithCreatedRecords(objectReferenceIdToOrgCreatedRecordIdMap: Record<string, string>, sObjectResults, orderedCollectionsApiRecordsDetailJustUpserted ) {

        for ( let i = 0; i < sObjectResults.length; i++) {

            const referenceName = orderedCollectionsApiRecordsDetailJustUpserted[i].attributes.referenceId;
            const recordId = sObjectResults[i]?.id;

            // A RECORD SALESFORCE REJECTED HAS NO Id: MAPPED, ITS CHILDREN'S FILE WOULD BE WRITTEN WITH A BARE undefined AND SKIPPED WHOLE
            if ( sObjectResults[i]?.success === false || typeof recordId !== 'string' ) {
                continue;
            }

            if ( !(referenceName in objectReferenceIdToOrgCreatedRecordIdMap) ) {
                objectReferenceIdToOrgCreatedRecordIdMap[referenceName] = recordId;
            }
        
        }

        return objectReferenceIdToOrgCreatedRecordIdMap;

    }

    static async makeCollectionsApiCall(preparedCollectionsApiDetail: any,
                                        aliasAuthenticationConnection: Connection,
                                        allOrNoneSelection: boolean,
                                        sobjectNameToUpsert) {

        const sobjectsResult = new Array<any>();
        const recordsToInsert = preparedCollectionsApiDetail.records;

        if (recordsToInsert && recordsToInsert.length > 0) {

            const collectionsApiRecordBatchSizeLimitPerRestCall = this.collectionsApiRecordBatchSizeLimit;

            // INSERTING RECORDS
            if (recordsToInsert.length > 0) {
             
                for (let i = 0; i < recordsToInsert.length; i += collectionsApiRecordBatchSizeLimitPerRestCall) {

                    const recordsBatchToInsert = recordsToInsert.slice(i, i + collectionsApiRecordBatchSizeLimitPerRestCall);

                    const chunkResults = await this.insertCollectionsApiCallout(
                        recordsBatchToInsert,
                        aliasAuthenticationConnection,
                        allOrNoneSelection,
                        sobjectNameToUpsert
                    );

                    sobjectsResult.push(...chunkResults);

                }

            }
            
        }

        return sobjectsResult;

    }

    static async insertCollectionsApiCallout(recordsBatchToInsert: any,
                                                aliasAuthenticationConnection: Connection,
                                                allOrNoneSelection: boolean,
                                                sobjectNameToInsert) {

        // allowRecursive IS OFF BELOW, SO ONE CALL IS ONE REQUEST: MORE THAN THE API TAKES IS REFUSED HERE, BEFORE ANYTHING IS SENT (#725)
        if ( Array.isArray(recordsBatchToInsert) && recordsBatchToInsert.length > this.collectionsApiRecordBatchSizeLimit ) {
            throw new SfError(`One insert request carries at most ${this.collectionsApiRecordBatchSizeLimit} records, and ${recordsBatchToInsert.length} were given.`);
        }

        const insertCollectionsApiResults = await aliasAuthenticationConnection
                                                    .sobject(sobjectNameToInsert) 
                                                    .insert(recordsBatchToInsert, { 
                                                        allowRecursive: false, 
                                                        allOrNone: allOrNoneSelection 
                                                    })
                                                    .catch((err) => {
                                                        throw new SfError(`Error importing records: ${err}`);
                                                    });

        return insertCollectionsApiResults;

    }

    /*
        One PATCH composite/sobjects request (#418): existing records by Id, at most
        collectionsApiRecordBatchSizeLimit of them, all-or-none as chosen. jsforce sends an array
        through composite/sobjects, and allowRecursive is off so it never splits the request itself:
        the caller decides what one request is. A failed request throws.
    */
    static async updateCollectionsApiCallout(recordsToUpdate: ReadonlyArray<{ Id: string; [fieldApiName: string]: unknown }>,
                                                aliasAuthenticationConnection: Connection,
                                                allOrNoneSelection: boolean,
                                                sobjectNameToUpdate: string): Promise<unknown> {

        if ( recordsToUpdate.length > this.collectionsApiRecordBatchSizeLimit ) {
            throw new SfError(`One update request carries at most ${this.collectionsApiRecordBatchSizeLimit} records, and ${recordsToUpdate.length} were given.`);
        }

        return aliasAuthenticationConnection
                    .sobject(sobjectNameToUpdate)
                    .update([...recordsToUpdate], {
                        allowRecursive: false,
                        allOrNone: allOrNoneSelection
                    });

    }

    static getObjectNameFromCollectionsApiFilePath(filePath: string): string | null {
        // expected filename pattern should be "collectionsApi-Example_Object__c.json"
        const matchObjectNameInFilePathRegex = /collectionsApi-(.*?)\.json$/;
        
        const expectedObjectNameMatch = filePath.match(matchObjectNameInFilePathRegex);
        
        if (expectedObjectNameMatch) {
            return expectedObjectNameMatch[1]; 
        } else {
            return null; 
        }

    }

    static async getDataSetChildDirectoriesNameToFilesMap(datasetDirectoryName: string): Promise<Record<string, string[]>> {

        const baseArtficactFilesDirectoryName = ConfigurationService.getBaseArtifactsFolderName();
        const datasetCollectionsApiFilesDirectoryName = ConfigurationService.getDatasetCollectionApiFilesFolderName();
        const childFoldersToRetrieveFilesFrom = [baseArtficactFilesDirectoryName, datasetCollectionsApiFilesDirectoryName];

        const childFolderToFilesMap = await this.getFilesFromChildDirectoriesBySharedParentDirectory(datasetDirectoryName, childFoldersToRetrieveFilesFrom);
        
        return childFolderToFilesMap;

    }

    static async getFilesFromChildDirectoriesBySharedParentDirectory(datasetParentDirectory: string, datasetChildDirectoriesToGetFilesFrom: string[]): Promise<Record<string, string[]>> {

        const filesByDirectory: Record<string, string[]> = {};
        for ( const childFolderName of datasetChildDirectoriesToGetFilesFrom ) {

            const fullPath = `${datasetParentDirectory}/${childFolderName}`;
            const files = await VSCodeWorkspaceService.getFilesInDirectory(fullPath);
            filesByDirectory[childFolderName] = files;

        }
    
        return filesByDirectory;
        
    }

    static async getTreecipeObjectsWrapperDetailByDataSetDirectoriesToFilesMap(datasetChildFoldersToFilesMap: Record<string, string[]>) {
        
        const expectedObjectsInfoWrapperNamePrefix = 'originalTreecipeWrapper';
        const baseArtifactFilesDirectory = ConfigurationService.getBaseArtifactsFolderName();

        const originalTreecipeWrapperFilePath = datasetChildFoldersToFilesMap[baseArtifactFilesDirectory].filter(
            fileName => fileName.includes(expectedObjectsInfoWrapperNamePrefix)
        );

        const treecipeObjectInfoWrapperJson = await VSCodeWorkspaceService.getFileContentByPath(originalTreecipeWrapperFilePath[0]);
        const treecipeObjectInfoWrapperDetail = JSON.parse(treecipeObjectInfoWrapperJson);

        return treecipeObjectInfoWrapperDetail;

    }

    static readonly maximumUnmatchedRecordTypeNamesInWarning = 20;

    /*
        Only a record's own RecordTypeId is resolved, and only when it EQUALS "<its object>.<DeveloperName>"
        for a record type the org returned for that object. A text replace over the whole JSON rewrote
        "Account.Business_Customer" with Business's Id whenever Business came back first, and rewrote any
        other field value that happened to contain the text (#167).
    */
    static updateCollectionApiJsonContentWithOrgRecordTypeIds(collectionsApiJson: string,
                                                                recordTypeDetailFromTargetOrg: unknown,
                                                                collectionsApiFileName?: string): string {

        const orgRecordTypeIdByObjectQualifiedName = this.buildOrgRecordTypeIdByObjectQualifiedName(recordTypeDetailFromTargetOrg);

        let collectionsApiDetail: unknown;
        try {
            collectionsApiDetail = JSON.parse(collectionsApiJson);
        } catch {
            return collectionsApiJson;
        }

        const records = (collectionsApiDetail as { records?: unknown } | null)?.records;
        if ( !Array.isArray(records) ) {
            return collectionsApiJson;
        }

        const unmatchedDeveloperNamesByObject: Map<string, Set<string>> = new Map();
        let isAnyRecordTypeIdResolved = false;

        for ( const recordCandidate of records ) {

            if ( recordCandidate === null || typeof recordCandidate !== 'object' || !Object.prototype.hasOwnProperty.call(recordCandidate, 'RecordTypeId') ) {
                continue;
            }

            const record = recordCandidate as { RecordTypeId: unknown; attributes?: { type?: unknown } };

            const recordTypeId = record.RecordTypeId;
            const objectApiName = record.attributes?.type;
            if ( typeof recordTypeId !== 'string' || typeof objectApiName !== 'string' ) {
                continue;
            }

            // a value with no dot is not "<object>.<DeveloperName>", such as an Id typed into the recipe
            if ( !recordTypeId.includes('.') ) {
                continue;
            }

            const objectQualifiedPrefix = `${objectApiName}.`;
            const orgRecordTypeId = recordTypeId.startsWith(objectQualifiedPrefix)
                ? orgRecordTypeIdByObjectQualifiedName.get(recordTypeId)
                : undefined;
            if ( orgRecordTypeId !== undefined ) {
                record.RecordTypeId = orgRecordTypeId;
                isAnyRecordTypeIdResolved = true;
                continue;
            }

            if ( !unmatchedDeveloperNamesByObject.has(objectApiName) ) {
                unmatchedDeveloperNamesByObject.set(objectApiName, new Set());
            }
            const unmatchedName = recordTypeId.startsWith(objectQualifiedPrefix)
                ? recordTypeId.slice(objectQualifiedPrefix.length)
                : recordTypeId;
            unmatchedDeveloperNamesByObject.get(objectApiName).add(unmatchedName);

        }

        this.warnOfUnmatchedRecordTypeDeveloperNames(unmatchedDeveloperNamesByObject, collectionsApiFileName);

        return isAnyRecordTypeIdResolved
            ? JSON.stringify(collectionsApiDetail, null, 2)
            : collectionsApiJson;

    }

    static buildOrgRecordTypeIdByObjectQualifiedName(recordTypeDetailFromTargetOrg: unknown): Map<string, string> {

        const orgRecordTypeIdByObjectQualifiedName: Map<string, string> = new Map();
        const orgRecordTypeRows = (recordTypeDetailFromTargetOrg as { records?: unknown } | null)?.records;
        const orgRecordTypes: Array<{ SobjectType?: unknown; DeveloperName?: unknown; Id?: unknown } | null> = Array.isArray(orgRecordTypeRows) ? orgRecordTypeRows : [];

        for ( const recordTypeInfo of orgRecordTypes ) {

            const objectName = recordTypeInfo?.SobjectType;
            const recordTypeDeveloperName = recordTypeInfo?.DeveloperName;
            const recordTypeIdForOrg = recordTypeInfo?.Id;
            if ( typeof objectName !== 'string' || typeof recordTypeDeveloperName !== 'string' || typeof recordTypeIdForOrg !== 'string' ) {
                continue;
            }

            orgRecordTypeIdByObjectQualifiedName.set(`${objectName}.${recordTypeDeveloperName}`, recordTypeIdForOrg);

        }

        return orgRecordTypeIdByObjectQualifiedName;

    }

    /*
        Each data set object's fields Salesforce fills itself, so an insert cannot set them: not
        createable AND calculated (formula, roll-up), auto number, or on ReadOnlyFields' standard list.
        A field that is only not createable because the user lacks permission is NOT here: its insert
        fails with the org's own error, which triage sends to the permissions sub-tab. Keyed by
        lowercase object and field api name, from the cached describe of the connection's own org.
        An object that could not be described has no entry, so nothing is removed from it.
    */
    static async readSalesforceFilledFieldApiNamesByObject(connection: Connection,
                                                           objectApiNames: string[],
                                                           orgUsername: string | undefined): Promise<Map<string, Set<string>>> {

        const salesforceFilledFieldApiNamesByObject = new Map<string, Set<string>>();
        // THE CONNECTION'S OWN USERNAME FIRST, SO NO OTHER ORG'S CACHED DESCRIBE CAN DECIDE WHAT IS LEFT OUT
        const describeUsername = ( typeof connection?.getUsername === 'function' ? connection.getUsername() : undefined ) ?? orgUsername;
        if ( !describeUsername || objectApiNames.length === 0 ) {
            return salesforceFilledFieldApiNamesByObject;
        }

        try {
            const describeResult = await SalesforceOrgService.describeObjects(describeUsername, objectApiNames, async () => connection);
            describeResult.outcomes
                .filter(describeOutcome => describeOutcome.describe !== undefined)
                .forEach(describeOutcome => {
                    const salesforceFilledFieldApiNames = describeOutcome.describe.fields
                        .filter(describeField => !describeField.isCreateable
                                                    && ( describeField.isCalculated
                                                        || describeField.isAutoNumber
                                                        || ReadOnlyFields.isStandardReadOnlyField(describeOutcome.describe.objectApiName, describeField.fieldApiName) ))
                        .map(describeField => describeField.fieldApiName.toLowerCase());
                    salesforceFilledFieldApiNamesByObject.set(describeOutcome.objectApiName.toLowerCase(), new Set(salesforceFilledFieldApiNames));
                });
        } catch {
            // NO DESCRIBE, NO REMOVAL: THE INSERT RUNS AS BEFORE AND THE ORG'S OWN ERROR NAMES THE FIELD
        }

        return salesforceFilledFieldApiNamesByObject;

    }

    // EACH RECORD WITHOUT THE FIELDS SALESFORCE FILLS ITSELF, COPIED ONLY WHEN ONE IS REMOVED; EACH Object.Field REMOVED IS ADDED TO removedObjectFields
    static removeSalesforceFilledFields(objectApiName: string,
                                        records: unknown[],
                                        salesforceFilledFieldApiNamesByObject: ReadonlyMap<string, ReadonlySet<string>>,
                                        removedObjectFields: Set<string>): unknown[] {

        const salesforceFilledFieldApiNames = salesforceFilledFieldApiNamesByObject.get(String(objectApiName).toLowerCase());
        if ( !salesforceFilledFieldApiNames || salesforceFilledFieldApiNames.size === 0 || !Array.isArray(records) ) {
            return records;
        }

        return records.map(record => {
            if ( !record || typeof record !== 'object' ) {
                return record;
            }
            const filledFieldApiNames = Object.keys(record)
                .filter(fieldApiName => fieldApiName !== 'attributes' && salesforceFilledFieldApiNames.has(fieldApiName.toLowerCase()));
            if ( filledFieldApiNames.length === 0 ) {
                return record;
            }
            const insertableRecord: Record<string, unknown> = { ...( record as Record<string, unknown> ) };
            filledFieldApiNames.forEach(fieldApiName => {
                delete insertableRecord[fieldApiName];
                removedObjectFields.add(`${objectApiName}.${fieldApiName}`);
            });
            return insertableRecord;
        });

    }

    static warnOfRemovedSalesforceFilledFields(removedObjectFields: ReadonlySet<string>): void {

        if ( removedObjectFields.size === 0 ) {
            return;
        }

        const maximumNames = this.maximumUnmatchedRecordTypeNamesInWarning;
        const sortedObjectFields = [...removedObjectFields].sort((first, second) => ( first < second ? -1 : ( first > second ? 1 : 0 ) ));
        const removedFieldList = sortedObjectFields
            .slice(0, maximumNames)
            .map(objectField => DirectoryProcessor.escapeForNotification(objectField))
            .join(', ');
        const unlistedNamesNote = sortedObjectFields.length > maximumNames ? ` and ${sortedObjectFields.length - maximumNames} more` : '';
        vscode.window.showWarningMessage(`Treecipe left out fields Salesforce fills itself, such as formula, roll-up summary and auto number fields, because the target org does not let an insert set them: ${removedFieldList}${unlistedNamesNote}. Regenerate the Treecipe to mark them READ ONLY in the recipe.`);

    }

    static warnOfUnmatchedRecordTypeDeveloperNames(unmatchedDeveloperNamesByObject: Map<string, Set<string>>, collectionsApiFileName?: string): void {

        if ( unmatchedDeveloperNamesByObject.size === 0 ) {
            return;
        }

        const maximumNames = this.maximumUnmatchedRecordTypeNamesInWarning;
        const unmatchedDescriptions = [...unmatchedDeveloperNamesByObject.entries()].map(([objectApiName, developerNames]) => {

            const quotedDeveloperNames = [...developerNames]
                .slice(0, maximumNames)
                .map(developerName => `"${DirectoryProcessor.escapeForNotification(developerName)}"`)
                .join(', ');
            const unlistedNamesNote = developerNames.size > maximumNames
                ? ` and ${developerNames.size - maximumNames} more`
                : '';
            return `${DirectoryProcessor.escapeForNotification(objectApiName)}: ${quotedDeveloperNames}${unlistedNamesNote}`;

        });

        const fileNote = collectionsApiFileName
            ? ` in ${DirectoryProcessor.escapeForNotification(collectionsApiFileName)}`
            : '';
        vscode.window.showWarningMessage(`Treecipe found RecordTypeId values${fileNote} naming record types the target org does not have for their object, and sent them unchanged, so Salesforce will reject those records. ${unmatchedDescriptions.join('; ')}. Create the record type in the org, or change the RecordTypeId in the recipe to a developer name the org has.`);

    }

    // THE NICKNAME A REFERENCE ID ENDS IN -- "Account_Reference_1__Account_NickName" GIVES "Account_NickName"
    // WHAT SnowfakeryRecipeProcessor.createCombinedNickNameReferenceForRecord WRITES FOR A RECORD WITH NO NICKNAME: AN API NAME, _Reference_, ITS ROW ID
    static readonly nicknamelessReferenceIdPattern = /^[A-Za-z][A-Za-z0-9_]*_Reference_\d+$/;

    static readNicknameFromReferenceId(referenceId: string): string | undefined {

        const referenceRegexMatch = /(Reference_\d+__)/;
        const splitReferenceIdentifiers = referenceId.split(referenceRegexMatch).filter(Boolean);
        const nicknameLookupReferenceMatchIndex = 2;
        return splitReferenceIdentifiers[nicknameLookupReferenceMatchIndex];

    }

    /*
        One file's records in the order they can be inserted. A record whose field IS the nickname of
        another record in the SAME file -- a child Account's ParentId naming the Account above it
        (#188) -- cannot be resolved until that record has an Id, and every record of a file used to
        go in one request, so it was sent with the nickname text as its lookup. Each round holds the
        records whose same-file references name a nickname some earlier round inserted; a file with
        none is one round, exactly the request it always was. References that can never be met (a
        cycle) are inserted together in a last round, as they were before, and Salesforce reports them.
    */
    static partitionRecordsIntoInsertRounds(records: unknown): unknown[][] {

        if ( !Array.isArray(records) || records.length === 0 ) {
            return [records as unknown[]];
        }

        const readFieldEntries = (record: unknown): Array<[string, unknown]> => ( record && typeof record === 'object' ? Object.entries(record) : [] );
        const nicknames = records.map(record => {
            const attributes = readFieldEntries(record).find(([fieldName]) => fieldName === 'attributes')?.[1];
            const referenceId = readFieldEntries(attributes).find(([attributeName]) => attributeName === 'referenceId')?.[1];
            return typeof referenceId === 'string' ? this.readNicknameFromReferenceId(referenceId) : undefined;
        });

        const recordIndexesByNickname = new Map<string, number[]>();
        nicknames.forEach((nickname, recordIndex) => {
            if ( !nickname ) {
                return;
            }
            const holderIndexes = recordIndexesByNickname.get(nickname);
            if ( holderIndexes ) {
                holderIndexes.push(recordIndex);
            } else {
                recordIndexesByNickname.set(nickname, [recordIndex]);
            }
        });

        // A NICKNAME HELD BY SEVERAL RECORDS IS A REFERENCE FROM ANY OF THEM, SO ONLY ITS FIRST TWO HOLDERS ARE NEEDED TO TELL "ANOTHER RECORD" FROM "ITSELF"
        const referencedNicknamesByRecordIndex = records.map((record, recordIndex) => {
            const referencedNicknames = new Set<string>();
            readFieldEntries(record).forEach(([fieldName, fieldValue]) => {
                if ( fieldName === 'attributes' || typeof fieldValue !== 'string' ) {
                    return;
                }
                const holderIndexes = recordIndexesByNickname.get(fieldValue);
                if ( holderIndexes && ( holderIndexes[0] !== recordIndex || holderIndexes.length > 1 ) ) {
                    referencedNicknames.add(fieldValue);
                }
            });
            return referencedNicknames;
        });

        const insertedNicknames = new Set<string>();
        let remainingRecordIndexes = records.map((_record, recordIndex) => recordIndex);
        const insertRounds: unknown[][] = [];

        while ( remainingRecordIndexes.length > 0 ) {

            const readyRecordIndexes = remainingRecordIndexes.filter(recordIndex => (
                [...referencedNicknamesByRecordIndex[recordIndex]].every(referencedNickname => insertedNicknames.has(referencedNickname))
            ));
            const roundRecordIndexes = readyRecordIndexes.length > 0 ? readyRecordIndexes : remainingRecordIndexes;
            const roundRecordIndexSet = new Set(roundRecordIndexes);

            insertRounds.push(roundRecordIndexes.map(recordIndex => records[recordIndex]));
            roundRecordIndexes.forEach(recordIndex => {
                if ( nicknames[recordIndex] ) {
                    insertedNicknames.add(nicknames[recordIndex]);
                }
            });
            remainingRecordIndexes = remainingRecordIndexes.filter(recordIndex => !roundRecordIndexSet.has(recordIndex));

        }

        return insertRounds;

    }

    static updateLookupReferencesInCollectionApiJson(collectionsApiJson: string, objectReferenceIdToOrgCreatedRecordIdMap: Record<string, string>) {

        const nicknameToOrgIdEntries: { nicknameValue: string; orgRecordId: string }[] = [];

        const orgRecordIdByNicknamelessReferenceId = new Map<string, string>();

        for (const [referenceIdKey, orgRecordId] of Object.entries(objectReferenceIdToOrgCreatedRecordIdMap)) {
            const nicknameValue = this.readNicknameFromReferenceId(referenceIdKey);
            if (nicknameValue && typeof orgRecordId === 'string') {
                nicknameToOrgIdEntries.push({ nicknameValue, orgRecordId });
            } else if ( typeof orgRecordId === 'string' && CollectionsApiService.nicknamelessReferenceIdPattern.test(referenceIdKey) ) {
                orgRecordIdByNicknamelessReferenceId.set(referenceIdKey, orgRecordId);
            }
        }

        /*
            Only a JSON string that IS the nickname is replaced -- never one that merely contains it,
            and never a key. A nested friend's nickname is built from its parent's
            ("Contact_Account_NickName" holds "Account_NickName"), so a substring replace rewrote
            the friend's own attributes.referenceId and lost every reference to it (#46). An exact
            match also makes the order of replacement irrelevant, which is why the nicknames are no
            longer sorted longest-first; records sharing a nickname keep insertion order, so the
            first inserted still wins.
        */
        for (const { nicknameValue, orgRecordId } of nicknameToOrgIdEntries) {
            const quotedNickname = JSON.stringify(nicknameValue);
            const quotedNicknameValuePattern = new RegExp(`${quotedNickname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\s*:)`, 'g');
            collectionsApiJson = collectionsApiJson.replace(quotedNicknameValuePattern, () => JSON.stringify(orgRecordId));
        }

        /*
            A snowfakery record carries no nickname, so its referenceId is <Object>_Reference_<id> alone,
            and a recipe that copies children per record type block (#622) writes its lookup as that same
            text. Only a field value that IS the whole referenceId is replaced -- never a key, and never a
            record's own attributes.referenceId. ONE pass over the file, whatever the map holds: a pattern
            per inserted record made a 10k-record snowfakery file take seconds.
        */
        if ( orgRecordIdByNicknamelessReferenceId.size > 0 ) {
            collectionsApiJson = collectionsApiJson.replace(
                /(?<!"referenceId"\s*:\s*)"([A-Za-z][A-Za-z0-9_]*_Reference_\d+)"(?!\s*:)/g,
                (quotedValue: string, referenceId: string) => ( orgRecordIdByNicknamelessReferenceId.has(referenceId)
                    ? JSON.stringify(orgRecordIdByNicknamelessReferenceId.get(referenceId))
                    : quotedValue )
            );
        }

        return collectionsApiJson;

    }

    static createCollectionsApiFile(objectApiName: string, collectionsApiFormattedRecords: any, uniqueTimeStampedFakeDataSetsFolderName: string ) {

        const expectedCollectionsApiOutputFile = this.buildCollectionsApiFileNameBySobjectName(objectApiName);
        const fullCollectionsApiFilePath = `${uniqueTimeStampedFakeDataSetsFolderName}/${expectedCollectionsApiOutputFile}`;

        const jsonStringFormattedRecords = JSON.stringify(collectionsApiFormattedRecords, null, 2);

        // WRITTEN BEFORE THIS RETURNS: THE COCKPIT'S TREE INSERT (#255) READS THE FILES THE MOMENT GENERATION ENDS
        fs.writeFileSync(fullCollectionsApiFilePath, jsonStringFormattedRecords);

    }

    static buildCollectionsApiFileNameBySobjectName(sobjectApiName: string):string {

        const collectionsApiFileName = `collectionsApi-${sobjectApiName}.json`;
        return collectionsApiFileName;

    }

    /**
     * Sort Collection API files based on relationship levels from the treecipe wrapper
     * Objects are sorted by their level property (0 = top-level parents, higher = deeper children)
     * This ensures parent records are inserted before child records
     */
    static sortCollectionApiFilesByRelationshipLevel(
        collectionApiFiles: string[], 
        treecipeObjectWrapperDetail: any
    ): string[] {
        
        const objectToObjectInfoMap = treecipeObjectWrapperDetail.ObjectToObjectInfoMap;
        
        // Sort files based on relationship level (lower levels first)
        return collectionApiFiles.sort((fileA, fileB) => {
            const objectA = this.getObjectNameFromCollectionsApiFilePath(fileA);
            const objectB = this.getObjectNameFromCollectionsApiFilePath(fileB);
            
            if (!objectA || !objectB) {
                return 0;
            }
            
            // Get the level from RelationshipDetail, default to 999 if not found
            const levelA = objectToObjectInfoMap[objectA]?.RelationshipDetail?.level ?? 999;
            const levelB = objectToObjectInfoMap[objectB]?.RelationshipDetail?.level ?? 999;
            
            return levelA - levelB;
        });
    }

}
