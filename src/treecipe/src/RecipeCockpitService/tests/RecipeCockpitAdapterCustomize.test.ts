import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

jest.mock('vscode', () => ({
    window: { createWebviewPanel: jest.fn(), withProgress: jest.fn(), showWarningMessage: jest.fn(), showInformationMessage: jest.fn(), showInputBox: jest.fn() },
    commands: { executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    ProgressLocation: { Notification: 15 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import { RecipeCockpitService } from '../RecipeCockpitService';
import { RecipeCockpitAdapterCustomize } from '../RecipeCockpitAdapterCustomize';
import { RecipeCockpitAdapterState } from '../RecipeCockpitAdapterState';
import { RecipeCockpitCustomTreecipeHost } from '../RecipeCockpitCustomTreecipeHost';
import { SalesforceOrgService } from '../../SalesforceOrgService/SalesforceOrgService';
import { VSCodeWorkspaceService } from '../../VSCodeWorkspace/VSCodeWorkspaceService';
import { FakerJSRecipeProcessor } from '../../FakerRecipeProcessor/FakerJSRecipeProcessor/FakerJSRecipeProcessor';
import { PythonTestHarness } from '../../RecipeYamlScalar/tests/mocks/PythonTestHarness';
import { answerInPanelConfirmationsThroughWarningMock } from './RecipeCockpitConfirmationAnswers';

/*
    "Create Treecipe from loaded records" (#803), host half, on the branches workspace's tree:
    Account, then Opportunity (with OpportunityLineItem), Claim__c and Case under it. The load
    the Adapter holds is set by hand: 2 Accounts, no Opportunity (so nothing under it), 6 Claims,
    and Case not read (its query failed). Every value carries a marker no written file may hold.
*/
const FIXTURE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'branchesWorkspace');
const RUN_TIMESTAMP = '2026-11-20T10-00-00';
const TREE_KEY = 'Account-thru-Case';
const ORG_USERNAME = 'qa@acme.example';
const ORG_LABEL = 'qa · qa@acme.example';
const ORG_VALUE_MARKER = 'ORGVALUE-803';

const FAKER_JS_RECIPE = `# Relationship Tree: RelationshipTree_1
# Child objects are nested under their parent's friends: block -- a friend's count is records PER parent record

# Account (Children: Opportunity, Claim__c, Case)
- object: Account
  nickname: Account_NickName
  count: 1
  fields:
    Name: \${{faker.company.name()}}
    Type: \${{ faker.helpers.arrayElement(['Customer','Prospect']) }}
  friends:
    # Opportunity (Parents: Account | Children: OpportunityLineItem)
    - object: Opportunity
      nickname: Opportunity_NickName
      count: 1
      fields:
        Name: \${{faker.company.catchPhrase()}}
        AccountId: Account_NickName
      friends:
        # OpportunityLineItem (Parents: Opportunity)
        - object: OpportunityLineItem
          nickname: OpportunityLineItem_NickName
          count: 1
          fields:
            Quantity: \${{ faker.number.int({min: 1, max: 99}) }}
            OpportunityId: Opportunity_NickName
    # Claim__c (Parents: Account)
    - object: Claim__c
      nickname: Claim__c_NickName
      count: 1
      fields:
        Summary__c: \${{ faker.lorem.sentence() }}
        Account__c: Account_NickName
    # Case (Parents: Account)
    - object: Case
      nickname: Case_NickName
      count: 1
      fields:
        Subject: \${{ faker.lorem.sentence() }}
        AccountId: Account_NickName
`;

type HeldLoad = NonNullable<typeof RecipeCockpitAdapterState.heldUpdaterRecords>;

const buildWorkspaceState = () => {
    const storedValues = new Map<string, unknown>();
    return {
        storedValues,
        get: jest.fn((key: string) => storedValues.get(key)) as jest.Mock,
        update: jest.fn((key: string, value: unknown) => {
            if ( value === undefined ) { storedValues.delete(key); } else { storedValues.set(key, JSON.parse(JSON.stringify(value))); }
            return Promise.resolve();
        }) as jest.Mock
    };
};

const accountRecords = () => [1, 2].map(recordNumber => ({ Id: `001${recordNumber}`, Name: `${ORG_VALUE_MARKER} Account ${recordNumber}`, Type: null }));
const claimRecords = () => [1, 2, 3, 4, 5, 6].map(recordNumber => ({ Id: `a0C${recordNumber}`, Summary__c: '', Account__c: `001${recordNumber % 2 + 1}` }));

answerInPanelConfirmationsThroughWarningMock();

describe('"Create Treecipe from loaded records" (#803), host half', () => {

    let workspaceRoot: string;
    let workspaceState: ReturnType<typeof buildWorkspaceState>;
    let receivedMessageHandler: (panelMessage: any) => Promise<void>;
    let disposeHandler: (() => void) | undefined;
    let postedPanelMessages: any[];

    const lastPosted = (command: string) => [...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === command);
    const previews = () => postedPanelMessages.filter(hostMessage => hostMessage.command === 'customTreecipePreview');
    const warnings = () => (vscode.window.showWarningMessage as jest.Mock).mock.calls.map(warningCall => String(warningCall[0]));
    const treeFolderPath = (runFolderName: string) => path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', runFolderName, TREE_KEY);

    const selectOrg = (orgUsername: string) => {
        RecipeCockpitService.recipeCockpitPanelState.dataOrgSelection = { orgDetail: { username: orgUsername } } as any;
    };

    const holdLoad = (renderSequence: number, overrides: Partial<HeldLoad> = {}) => {
        RecipeCockpitAdapterState.heldUpdaterRecords = {
            resultKey: 'held load',
            workspaceRoot: workspaceRoot,
            renderSequence: renderSequence,
            folderName: TREE_KEY,
            orgUsername: ORG_USERNAME,
            recordsByObjectApiName: new Map<string, Record<string, unknown>[]>([['Account', accountRecords()], ['Opportunity', []], ['Claim__c', claimRecords()]]),
            loadedFieldApiNamesByObjectApiName: new Map([
                ['Account', ['Id', 'Name', 'Type']],
                ['Opportunity', ['Id', 'Name', 'AccountId']],
                // Subject IS NOT READ ON Case, AND Case's QUERY FAILED
                ['Claim__c', ['Id', 'Summary__c', 'Account__c']]
            ]),
            parentObjectApiName: 'Account',
            whereClausesByObjectApiName: new Map(),
            isTruncated: false,
            columnFieldApiNamesByObjectApiName: new Map(),
            lookupFieldApiNamesByObjectApiName: new Map(),
            postedPageIndexesByObjectApiName: new Map(),
            columnPlansByObjectApiName: new Map(),
            newRecordsTargetsByObjectApiName: new Map(),
            prerequisiteColumnPlansByObjectApiName: new Map(),
            requiredColumnPlansByObjectApiName: new Map(),
            nameTagColumnPlansByObjectApiName: new Map(),
            prerequisiteGraph: {
                loadParentObjectApiName: 'Account',
                objects: [
                    { objectApiName: 'Account', loadState: 'read', loadedRecordCount: 2, isExcluded: false, lookups: [] },
                    { objectApiName: 'Opportunity', loadState: 'read', loadedRecordCount: 0, isExcluded: false, lookups: [] },
                    { objectApiName: 'OpportunityLineItem', loadState: 'read', loadedRecordCount: 0, isExcluded: false, lookups: [] },
                    { objectApiName: 'Claim__c', loadState: 'read', loadedRecordCount: 6, isExcluded: false, lookups: [] },
                    { objectApiName: 'Case', loadState: 'notRead', loadedRecordCount: 0, isExcluded: false, lookups: [] }
                ]
            },
            ...overrides
        };
        RecipeCockpitService.recipeCockpitPanelState.updaterRecordsMessage = {
            command: 'updaterRecords', renderSequence: renderSequence, treeKey: TREE_KEY, orgLabel: ORG_LABEL, objects: [], prerequisiteGraph: { loadParentObjectApiName: 'Account', objects: [] }
        };
    };

    const openAndDraw = async () => {
        await RecipeCockpitService.openRecipeCockpitPanel(workspaceRoot, workspaceState);
        await receivedMessageHandler({ command: 'ready' });
        const recipeDataMessage = lastPosted('recipeData');
        await receivedMessageHandler({ command: 'rendered', renderSequence: recipeDataMessage.renderSequence });
        selectOrg(ORG_USERNAME);
        return recipeDataMessage;
    };
    const startFromLoadedRecords = (renderSequence: number, overrides: Record<string, unknown> = {}) => receivedMessageHandler({
        command: 'previewCustomTreecipeFromLoadedRecords', treeKey: TREE_KEY, renderSequence: renderSequence, previewSequence: 1, ...overrides
    });
    const saveFromStart = async (renderSequence: number) => {
        const { branchStart } = lastPosted('customTreecipePreview');
        await receivedMessageHandler({
            command: 'saveCustomTreecipe', treeKey: TREE_KEY, renderSequence: renderSequence, name: 'From the load', fromLoadedRecords: true,
            removedObjectApiNames: branchStart.removedObjectApiNames, removedFields: branchStart.removedFields ?? [], outOfRunObjectApiNames: []
        });
    };
    const makeFakerJsRun = () => {
        const generatedRecipesPath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes');
        fs.renameSync(path.join(generatedRecipesPath, `recipe-${RUN_TIMESTAMP}`), path.join(generatedRecipesPath, `recipe-fakerjs-${RUN_TIMESTAMP}`));
        ['Account-thru-Case', 'Lead-ONLY'].forEach(treeFolderName => {
            const folderPath = path.join(generatedRecipesPath, `recipe-fakerjs-${RUN_TIMESTAMP}`, treeFolderName);
            fs.renameSync(path.join(folderPath, `recipe--${treeFolderName}-${RUN_TIMESTAMP}.yml`), path.join(folderPath, `recipe-fakerjs--${treeFolderName}-${RUN_TIMESTAMP}.yml`));
        });
        fs.writeFileSync(path.join(treeFolderPath(`recipe-fakerjs-${RUN_TIMESTAMP}`), `recipe-fakerjs--${TREE_KEY}-${RUN_TIMESTAMP}.yml`), FAKER_JS_RECIPE);
    };
    const readSavedRecipe = (runFolderName: string) => {
        const customFolderPath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', runFolderName, `custom-${TREE_KEY}`);
        const recipeFileName = fs.readdirSync(customFolderPath).find(fileName => fileName.endsWith('.yml')) as string;
        return { customFolderPath: customFolderPath, recipeFilePath: path.join(customFolderPath, recipeFileName), recipeText: fs.readFileSync(path.join(customFolderPath, recipeFileName), 'utf8') };
    };
    const countOf = (recipeText: string, objectApiName: string) => {
        const objectLines = recipeText.split('\n');
        const objectLineIndex = objectLines.findIndex(line => line.trim() === `- object: ${objectApiName}`);
        return objectLines.slice(objectLineIndex).find(line => line.trim().startsWith('count:'))?.trim();
    };
    const listWorkspaceFiles = (folderPath: string): string[] => fs.readdirSync(folderPath, { withFileTypes: true })
        .flatMap(entry => entry.isDirectory() ? listWorkspaceFiles(path.join(folderPath, entry.name)) : [path.join(folderPath, entry.name)]);

    beforeEach(() => {
        workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-customize-'));
        fs.cpSync(FIXTURE_WORKSPACE_ROOT, workspaceRoot, { recursive: true });
        workspaceState = buildWorkspaceState();
        RecipeCockpitService.selectedCustomTreeFolderNameByRunFolderName.clear();
        RecipeCockpitAdapterState.clearHeldUpdaterRecords();
        postedPanelMessages = [];
        (vscode.window.showInformationMessage as jest.Mock).mockReset().mockResolvedValue(undefined);
        (vscode.window.showWarningMessage as jest.Mock).mockClear();
        (vscode.window.createWebviewPanel as jest.Mock).mockImplementation(() => ({
            reveal: jest.fn(),
            dispose: jest.fn(),
            onDidDispose: jest.fn().mockImplementation((handler: () => void) => { disposeHandler = handler; return { dispose: jest.fn() }; }),
            webview: {
                html: '',
                postMessage: jest.fn().mockImplementation((hostMessage: any) => { postedPanelMessages.push(hostMessage); return Promise.resolve(true); }),
                onDidReceiveMessage: jest.fn().mockImplementation((messageHandler: (panelMessage: any) => Promise<void>) => {
                    receivedMessageHandler = messageHandler;
                    return { dispose: jest.fn() };
                })
            }
        }));
        jest.spyOn(VSCodeWorkspaceService, 'createStatusBarPhaseItem').mockImplementation((initialMessage: string) => ({ text: initialMessage, dispose: jest.fn() }) as any);
    });

    afterEach(() => {
        disposeHandler?.();
        disposeHandler = undefined;
        RecipeCockpitAdapterState.clearHeldUpdaterRecords();
        RecipeCockpitService.selectedCustomTreeFolderNameByRunFolderName.clear();
        fs.rmSync(workspaceRoot, { recursive: true, force: true });
    });

    describe('the start', () => {

        it('removes each object the load read no records of and each read field no loaded record fills, and keeps what the load never reached or read', async () => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);

            await startFromLoadedRecords(recipeDataMessage.renderSequence, { previewSequence: 4 });

            const preview = lastPosted('customTreecipePreview');
            expect(preview).toMatchObject({ treeKey: TREE_KEY, renderSequence: recipeDataMessage.renderSequence, previewSequence: 4, keptObjectCount: 3, objectCount: 5 });
            expect(preview.branchStart).toEqual({
                // Case's QUERY FAILED: NOT READ IS NOT EMPTY
                removedObjectApiNames: ['Opportunity', 'OpportunityLineItem'],
                noRecordObjectApiNames: ['Opportunity', 'OpportunityLineItem'],
                noRecordOrgLabel: ORG_LABEL,
                // Account.Name IS REQUIRED AND FILLED; Claim__c.Account__c IS THE LOOKUP TO ITS KEPT PARENT; Id IS NO RECIPE FIELD
                removedFields: [{ objectApiName: 'Account', fieldApiName: 'Type' }, { objectApiName: 'Claim__c', fieldApiName: 'Summary__c' }],
                emptyFieldOrgLabel: ORG_LABEL
            });
            const excludedFields = Object.fromEntries(preview.fieldSelection.objects.map((objectFieldSelection: any) => [objectFieldSelection.objectApiName, objectFieldSelection.excludedFieldApiNames]));
            expect(excludedFields).toMatchObject({ Account: ['Type'], Claim__c: ['Summary__c'] });

        });

        it('keeps a field one loaded record fills, and a field no record answered a key for', async () => {

            const recipeDataMessage = await openAndDraw();
            const accounts = accountRecords();
            accounts[1].Type = 'Customer' as any;
            holdLoad(recipeDataMessage.renderSequence, {
                recordsByObjectApiName: new Map<string, Record<string, unknown>[]>([['Account', accounts], ['Opportunity', []], ['Claim__c', claimRecords().map(({ Summary__c, ...claim }) => claim)]])
            });

            await startFromLoadedRecords(recipeDataMessage.renderSequence);

            expect(lastPosted('customTreecipePreview').branchStart.removedFields).toEqual([]);

        });

        it('says it was made from a sample when the load stopped at its cap', async () => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence, { isTruncated: true });

            await startFromLoadedRecords(recipeDataMessage.renderSequence);

            expect(lastPosted('customTreecipePreview').branchStart.sampledRecordCount).toBe(8);

        });

        it('leaves out a field the card locks, as its ✕ would be off', async () => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);
            const buildCustomTreecipeTree = RecipeCockpitCustomTreecipeHost.buildCustomTreecipeTree.bind(RecipeCockpitCustomTreecipeHost);
            jest.spyOn(RecipeCockpitCustomTreecipeHost, 'buildCustomTreecipeTree').mockImplementation((...buildArguments) => {
                const customTree = buildCustomTreecipeTree(...buildArguments);
                return { ...customTree, fieldSelection: { objects: [{ objectApiName: 'Account', excludedFieldApiNames: [], lockedFields: [{ fieldApiName: 'Type', reason: 'locked' }] }] } };
            });

            await startFromLoadedRecords(recipeDataMessage.renderSequence);

            expect(lastPosted('customTreecipePreview').branchStart.removedFields).toEqual([{ objectApiName: 'Claim__c', fieldApiName: 'Summary__c' }]);

        });

        it('sends no request to the org', async () => {

            const getConnection = jest.spyOn(SalesforceOrgService, 'getConnection');
            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);

            await startFromLoadedRecords(recipeDataMessage.renderSequence);
            await saveFromStart(recipeDataMessage.renderSequence);

            expect(getConnection).not.toHaveBeenCalled();

        });

    });

    describe('when the load is no longer this card\'s', () => {

        it.each([
            ['no load is held', () => RecipeCockpitAdapterState.clearHeldUpdaterRecords(), 'no records of it are held'],
            ['the load is another tree\'s', () => { (RecipeCockpitAdapterState.heldUpdaterRecords as HeldLoad).folderName = 'Lead-ONLY'; }, 'no records of it are held'],
            ['another org is selected now', () => selectOrg('dev@acme.example'), 'another org'],
            ['the load was of another model', () => { (RecipeCockpitAdapterState.heldUpdaterRecords as HeldLoad).renderSequence -= 1; }, 'the run on screen changed'],
            ['the load read no parent records', () => { (RecipeCockpitAdapterState.heldUpdaterRecords as HeldLoad).recordsByObjectApiName.set('Account', []); }, 'read no Account records']
        ])('answers a refused start and one warning naming the tree, when %s', async (_case, dropLoad, expectedReason) => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);
            dropLoad();

            await startFromLoadedRecords(recipeDataMessage.renderSequence);

            expect(previews()).toEqual([expect.objectContaining({ isStartRefused: true, treeKey: TREE_KEY, previewSequence: 1 })]);
            expect(previews()[0].branchStart).toBeUndefined();
            expect(warnings()).toEqual([expect.stringContaining(`No Treecipe was started from the loaded records of`)]);
            expect(warnings()[0]).toContain(expectedReason);

        });

        it('saves nothing when the load went between the start and the save', async () => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);
            await startFromLoadedRecords(recipeDataMessage.renderSequence);
            RecipeCockpitAdapterState.clearHeldUpdaterRecords();

            await saveFromStart(recipeDataMessage.renderSequence);

            expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', `recipe-${RUN_TIMESTAMP}`, `custom-${TREE_KEY}`))).toBeFalse();
            expect(warnings().at(-1)).toContain('its counts come from the loaded records, and no records of it are held');

        });

        it.each([
            ['a render no longer on screen', { renderSequence: -1 }],
            ['a card the model did not draw', { treeKey: 'Another-Tree' }],
            ['a preview sequence that is not a number', { previewSequence: 'first' }]
        ])('is refused by the router, answering nothing, for %s', async (_case, overrides) => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);

            await startFromLoadedRecords(recipeDataMessage.renderSequence, overrides);

            expect(previews()).toEqual([]);
            expect(warnings()).toEqual([]);

        });

        it('reads only the card from the panel: names it adds are not used', async () => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);

            await startFromLoadedRecords(recipeDataMessage.renderSequence, { removedObjectApiNames: ['Claim__c'], branchIndex: 0 });

            expect(lastPosted('customTreecipePreview').branchStart.removedObjectApiNames).toEqual(['Opportunity', 'OpportunityLineItem']);

        });

    });

    describe('Save as new Treecipe', () => {

        it('writes a snowfakery copy with every loaded object\'s total as its count, loading in PyYAML', async () => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);
            await startFromLoadedRecords(recipeDataMessage.renderSequence);

            await saveFromStart(recipeDataMessage.renderSequence);

            const saved = readSavedRecipe(`recipe-${RUN_TIMESTAMP}`);
            expect([...saved.recipeText.matchAll(/- object: (\w+)/g)].map(objectMatch => objectMatch[1])).toEqual(['Account', 'Claim__c', 'Case']);
            expect(countOf(saved.recipeText, 'Account')).toBe('count: 2');
            expect(countOf(saved.recipeText, 'Claim__c')).toBe('count: 6');
            // NOTHING WAS LOADED OF Case: IT KEEPS THE CARD'S COUNT
            expect(countOf(saved.recipeText, 'Case')).toBe('count: 1');
            expect(saved.recipeText).not.toContain('Type:');
            expect(saved.recipeText).not.toContain('Summary__c:');

        });

        PythonTestHarness.testRequiringModules('yaml')('the snowfakery copy loads in PyYAML, snowfakery\'s parser, with the load\'s counts', async () => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);
            await startFromLoadedRecords(recipeDataMessage.renderSequence);
            await saveFromStart(recipeDataMessage.renderSequence);

            const [loadedRecipe] = PythonTestHarness.loadWithPyYaml([readSavedRecipe(`recipe-${RUN_TIMESTAMP}`).recipeText]) as Array<Array<{ object: string; count: number }>>;
            expect(loadedRecipe.map(recipeObject => [recipeObject.object, recipeObject.count])).toEqual([['Account', 2], ['Claim__c', 6], ['Case', 1]]);

        });

        it('writes a faker-js copy whose friend counts are records per parent, and generates with faker-js', async () => {

            makeFakerJsRun();
            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);
            await startFromLoadedRecords(recipeDataMessage.renderSequence);

            await saveFromStart(recipeDataMessage.renderSequence);

            const saved = readSavedRecipe(`recipe-fakerjs-${RUN_TIMESTAMP}`);
            expect(countOf(saved.recipeText, 'Account')).toBe('count: 2');
            // 6 CLAIMS OVER 2 ACCOUNTS
            expect(countOf(saved.recipeText, 'Claim__c')).toBe('count: 3');

            const generatedRecords = JSON.parse(await new FakerJSRecipeProcessor().generateFakeDataBySelectedRecipeFile(saved.recipeFilePath) as string) as Array<{ object: string }>;
            const recordCountsByObject = generatedRecords.reduce((counts: Record<string, number>, generatedRecord) => ({ ...counts, [generatedRecord.object]: ( counts[generatedRecord.object] ?? 0 ) + 1 }), {});
            expect(recordCountsByObject).toEqual({ Account: 2, Claim__c: 6, Case: 2 });

        });

        it('writes no value read from the org, and leaves the source recipe and the loaded records as they were', async () => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);
            const heldLoad = RecipeCockpitAdapterState.heldUpdaterRecords as HeldLoad;
            const heldRecordsBefore = JSON.stringify([...heldLoad.recordsByObjectApiName]);
            const sourceRecipePath = path.join(treeFolderPath(`recipe-${RUN_TIMESTAMP}`), `recipe--${TREE_KEY}-${RUN_TIMESTAMP}.yml`);
            const sourceBefore = fs.readFileSync(sourceRecipePath);
            await startFromLoadedRecords(recipeDataMessage.renderSequence);

            await saveFromStart(recipeDataMessage.renderSequence);

            const writtenFilePaths = listWorkspaceFiles(readSavedRecipe(`recipe-${RUN_TIMESTAMP}`).customFolderPath);
            expect(writtenFilePaths).toHaveLength(2);
            writtenFilePaths.forEach(writtenFilePath => expect([writtenFilePath, fs.readFileSync(writtenFilePath, 'utf8').includes(ORG_VALUE_MARKER)]).toEqual([writtenFilePath, false]));
            expect(JSON.stringify([...workspaceState.storedValues])).not.toContain(ORG_VALUE_MARKER);
            expect(fs.readFileSync(sourceRecipePath)).toEqual(sourceBefore);
            // THE SAVE OPENS THE NEW TREE, A NEW MODEL, WHICH LETS THE LOAD GO AS ANY RELOAD DOES; NOTHING IN ITS RECORDS WAS CHANGED BEFORE THAT
            expect(JSON.stringify([...heldLoad.recordsByObjectApiName])).toBe(heldRecordsBefore);

        });

        it('lists no count the recipe already holds, and none for a friend whose parent had nothing loaded', async () => {

            makeFakerJsRun();
            const recipeDataMessage = await openAndDraw();
            // 2 CLAIMS OVER 2 ACCOUNTS IS THE RECIPE'S OWN 1 PER ACCOUNT
            holdLoad(recipeDataMessage.renderSequence, {
                recordsByObjectApiName: new Map<string, Record<string, unknown>[]>([['Account', accountRecords()], ['Opportunity', []], ['Claim__c', claimRecords().slice(0, 2)], ['OpportunityLineItem', [{ Id: '00k1' }]]])
            });
            const plan = RecipeCockpitAdapterCustomize.planStart(RecipeCockpitService.recipeCockpitPanelState, recipeDataMessage.recipe.trees.find((tree: any) => tree.treeKey === TREE_KEY));

            // OpportunityLineItem'S COUNT PARENT, Opportunity, HAD NONE LOADED: IT KEEPS THE CARD'S
            expect('objectCounts' in plan && plan.objectCounts).toEqual([{ objectApiName: 'Account', count: 2 }]);

        });

        it('compares the load with the card\'s changed count, not the recipe\'s count: line, so a save never keeps a count the load did not give', async () => {

            makeFakerJsRun();
            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence, {
                recordsByObjectApiName: new Map<string, Record<string, unknown>[]>([['Account', accountRecords()], ['Opportunity', []], ['Claim__c', claimRecords().slice(0, 2)], ['OpportunityLineItem', [{ Id: '00k1' }]]])
            });
            const tree = recipeDataMessage.recipe.trees.find((candidateTree: any) => candidateTree.treeKey === TREE_KEY);

            // THE CARD SAYS 9 ACCOUNTS AND THE LOAD READ 2: THE LOAD'S 2 IS LISTED, SO THE MERGE REPLACES THE 9
            tree.objectCounts = [{ objectApiName: 'Account', count: 9 }];
            const changedCardPlan = RecipeCockpitAdapterCustomize.planStart(RecipeCockpitService.recipeCockpitPanelState, tree);
            expect('objectCounts' in changedCardPlan && changedCardPlan.objectCounts).toEqual([{ objectApiName: 'Account', count: 2 }]);
            expect(RecipeCockpitCustomTreecipeHost.mergeObjectCounts(tree.objectCounts, 'objectCounts' in changedCardPlan ? changedCardPlan.objectCounts : []))
                .toEqual([{ objectApiName: 'Account', count: 2 }]);

            // THE CARD ALREADY SAYS 2: NOTHING TO LIST
            tree.objectCounts = [{ objectApiName: 'Account', count: 2 }];
            const sameCountPlan = RecipeCockpitAdapterCustomize.planStart(RecipeCockpitService.recipeCockpitPanelState, tree);
            expect('objectCounts' in sameCountPlan && sameCountPlan.objectCounts).toEqual([]);

        });

        it('mergeObjectCounts replaces only the same occurrence, nickname included', () => {

            const cardObjectCounts = [{ objectApiName: 'Contact', nickname: 'Contact_child_A', count: 4 }, { objectApiName: 'Contact', nickname: 'Contact_child_B', count: 6 }, { objectApiName: 'Account', count: 3 }];
            const loadedObjectCounts = [{ objectApiName: 'Contact', nickname: 'Contact_child_B', count: 2 }];

            expect(RecipeCockpitCustomTreecipeHost.mergeObjectCounts(cardObjectCounts, loadedObjectCounts)).toEqual([
                { objectApiName: 'Contact', nickname: 'Contact_child_A', count: 4 },
                { objectApiName: 'Account', count: 3 },
                { objectApiName: 'Contact', nickname: 'Contact_child_B', count: 2 }
            ]);

        });

        it('lists no count without a model on screen, and the executor answers nothing for a card gone by then', async () => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);
            const tree = recipeDataMessage.recipe.trees.find((candidateTree: any) => candidateTree.treeKey === TREE_KEY);

            expect(RecipeCockpitAdapterCustomize.listLoadedObjectCounts({ recipeDataMessage: undefined } as any, tree, RecipeCockpitAdapterState.heldUpdaterRecords as HeldLoad)).toEqual([]);

            await RecipeCockpitCustomTreecipeHost.executePanelAction(RecipeCockpitService, RecipeCockpitService.recipeCockpitPanel as vscode.WebviewPanel,
                { kind: 'previewCustomTreecipeFromLoadedRecords', treeKey: 'Another-Tree', previewSequence: 1 });
            expect(previews()).toEqual([]);
            expect(warnings()).toEqual([]);

        });

        it('without fromLoadedRecords keeps the card\'s counts, as before', async () => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);
            await startFromLoadedRecords(recipeDataMessage.renderSequence);
            const { branchStart } = lastPosted('customTreecipePreview');

            await receivedMessageHandler({
                command: 'saveCustomTreecipe', treeKey: TREE_KEY, renderSequence: recipeDataMessage.renderSequence, name: '',
                removedObjectApiNames: branchStart.removedObjectApiNames, removedFields: [], outOfRunObjectApiNames: []
            });

            expect(countOf(readSavedRecipe(`recipe-${RUN_TIMESTAMP}`).recipeText, 'Account')).toBe('count: 1');

        });

        it('refuses a fromLoadedRecords that is not true or false', async () => {

            const recipeDataMessage = await openAndDraw();
            holdLoad(recipeDataMessage.renderSequence);

            await receivedMessageHandler({
                command: 'saveCustomTreecipe', treeKey: TREE_KEY, renderSequence: recipeDataMessage.renderSequence, name: '', fromLoadedRecords: 'yes',
                removedObjectApiNames: ['Case'], removedFields: [], outOfRunObjectApiNames: []
            });

            expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', `recipe-${RUN_TIMESTAMP}`, `custom-${TREE_KEY}`))).toBeFalse();

        });

    });

});

describe('RecipeCockpitAdapterCustomize rules (#803)', () => {

    it('listEmptyFieldApiNames: null, missing and \'\' are empty; 0 and false are values; a field no record has a key for is not known to be empty', () => {

        const records = [{ Blank__c: null, Zero__c: 0, Off__c: false, Text__c: '' }, { Blank__c: undefined, Zero__c: null, Off__c: null, Text__c: '' }];

        expect(RecipeCockpitAdapterCustomize.listEmptyFieldApiNames(records, ['Blank__c', 'Zero__c', 'Off__c', 'Text__c', 'Unanswered__c'])).toEqual(['Blank__c', 'Text__c']);
        expect(RecipeCockpitAdapterCustomize.listEmptyFieldApiNames([], ['Blank__c'])).toEqual([]);

    });

    it('listEmptyFieldApiNames reads only own keys, so a field named __proto__ or toString is not found on the prototype', () => {

        expect(RecipeCockpitAdapterCustomize.listEmptyFieldApiNames([{ Name: 'x' }], ['toString', '__proto__'])).toEqual([]);

    });

});
