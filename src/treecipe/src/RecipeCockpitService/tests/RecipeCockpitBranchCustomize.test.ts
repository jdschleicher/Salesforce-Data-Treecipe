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
import { RecipeCockpitBranchFieldHeatRun } from '../RecipeCockpitBranchFieldHeatRun';
import { RecipeCockpitBranchHeatRun } from '../RecipeCockpitBranchHeatRun';
import { RECIPE_COCKPIT_BRANCH_CHOICES_STATE_KEY, RECIPE_COCKPIT_BRANCH_CHOICES_VERSION } from '../RecipeCockpitBranchesHost';
import { RECIPE_COCKPIT_CUSTOM_TREECIPE_VERSION, RecipeCockpitCustomTreecipe } from '../RecipeCockpitCustomTreecipe';
import { RecipeCockpitTreeHistory } from '../RecipeCockpitTreeHistory';
import { RecipeCockpitCustomTreecipeHost } from '../RecipeCockpitCustomTreecipeHost';
import { VSCodeWorkspaceService } from '../../VSCodeWorkspace/VSCodeWorkspaceService';
import { answerInPanelConfirmationsThroughWarningMock } from './RecipeCockpitConfirmationAnswers';

/*
    The branches workspace's shared tree: Account is shared, and three branches hang off it, in
    this order: Opportunity (with OpportunityLineItem), Claim__c, Case.
*/
const FIXTURE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'branchesWorkspace');
const RUN_TIMESTAMP = '2026-11-20T10-00-00';
const TREE_KEY = 'Account-thru-Case';
const CLAIM_BRANCH_INDEX = 1;

// THE SAME TREE AS A faker-js RECIPE: CHILDREN NESTED UNDER friends:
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

answerInPanelConfirmationsThroughWarningMock();

describe('"Customize from this branch" (#768), host half', () => {

    let workspaceRoot: string;
    let workspaceState: ReturnType<typeof buildWorkspaceState>;
    let receivedMessageHandler: (panelMessage: any) => Promise<void>;
    let disposeHandler: (() => void) | undefined;
    let postedPanelMessages: any[];

    const lastPosted = (command: string) => [...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === command);
    const previews = () => postedPanelMessages.filter(hostMessage => hostMessage.command === 'customTreecipePreview');
    const openAndDraw = async () => {
        await RecipeCockpitService.openRecipeCockpitPanel(workspaceRoot, workspaceState);
        await receivedMessageHandler({ command: 'ready' });
        const recipeDataMessage = lastPosted('recipeData');
        await receivedMessageHandler({ command: 'rendered', renderSequence: recipeDataMessage.renderSequence });
        return recipeDataMessage;
    };
    const customizeFromBranch = (renderSequence: number, overrides: Record<string, unknown> = {}) => receivedMessageHandler({
        command: 'previewCustomTreecipeFromBranch', treeKey: TREE_KEY, renderSequence: renderSequence, previewSequence: 1, branchIndex: CLAIM_BRANCH_INDEX, ...overrides
    });
    const markShared = (markedSharedObjectApiNames: string[], markedNotSharedObjectApiNames: string[] = []) => workspaceState.storedValues.set(RECIPE_COCKPIT_BRANCH_CHOICES_STATE_KEY, {
        version: RECIPE_COCKPIT_BRANCH_CHOICES_VERSION,
        choicesByFolderName: { [TREE_KEY]: { markedSharedObjectApiNames: markedSharedObjectApiNames, markedNotSharedObjectApiNames: markedNotSharedObjectApiNames } }
    });
    const treeFolderPath = (runFolderName: string) => path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', runFolderName, TREE_KEY);
    // THE RUN TURNED INTO A faker-js RUN: THE FOLDER AND RECIPE PREFIX ARE WHAT NAME THE BACKEND
    const makeFakerJsRun = () => {
        const generatedRecipesPath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes');
        fs.renameSync(path.join(generatedRecipesPath, `recipe-${RUN_TIMESTAMP}`), path.join(generatedRecipesPath, `recipe-fakerjs-${RUN_TIMESTAMP}`));
        ['Account-thru-Case', 'Lead-ONLY'].forEach(treeFolderName => {
            const folderPath = path.join(generatedRecipesPath, `recipe-fakerjs-${RUN_TIMESTAMP}`, treeFolderName);
            fs.renameSync(path.join(folderPath, `recipe--${treeFolderName}-${RUN_TIMESTAMP}.yml`), path.join(folderPath, `recipe-fakerjs--${treeFolderName}-${RUN_TIMESTAMP}.yml`));
        });
        fs.writeFileSync(path.join(treeFolderPath(`recipe-fakerjs-${RUN_TIMESTAMP}`), `recipe-fakerjs--${TREE_KEY}-${RUN_TIMESTAMP}.yml`), FAKER_JS_RECIPE);
    };

    beforeEach(() => {
        workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'branch-customize-'));
        fs.cpSync(FIXTURE_WORKSPACE_ROOT, workspaceRoot, { recursive: true });
        workspaceState = buildWorkspaceState();
        RecipeCockpitService.selectedCustomTreeFolderNameByRunFolderName.clear();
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
        RecipeCockpitService.selectedCustomTreeFolderNameByRunFolderName.clear();
        fs.rmSync(workspaceRoot, { recursive: true, force: true });
    });

    describe('the answer', () => {

        it('is the modal\'s own preview for a removal of every object outside the branch and the shared objects', async () => {

            const recipeDataMessage = await openAndDraw();

            await customizeFromBranch(recipeDataMessage.renderSequence, { previewSequence: 3 });

            const preview = lastPosted('customTreecipePreview');
            expect(preview).toMatchObject({
                treeKey: TREE_KEY,
                renderSequence: recipeDataMessage.renderSequence,
                previewSequence: 3,
                keptObjectCount: 2,
                objectCount: 5,
                folderName: `custom-${TREE_KEY}`,
                branchStart: { removedObjectApiNames: ['Opportunity', 'OpportunityLineItem', 'Case'], noRecordObjectApiNames: [] }
            });
            expect(preview.branchStart.noRecordOrgLabel).toBeUndefined();
            // THE CASCADE IS THE HOST'S, AS FOR A ✕: EACH OBJECT THE READER WOULD HAVE REMOVED BY HAND IS A DIRECT REMOVAL
            expect(preview.objectSelection.exclusions.map((exclusion: any) => [exclusion.objectApiName, exclusion.kind])).toEqual([
                ['Opportunity', 'excluded'], ['OpportunityLineItem', 'excluded'], ['Case', 'excluded']
            ]);

        });

        it('is the same preview the modal gets by posting those names itself', async () => {

            const recipeDataMessage = await openAndDraw();

            await customizeFromBranch(recipeDataMessage.renderSequence);
            await receivedMessageHandler({
                command: 'previewCustomTreecipe', treeKey: TREE_KEY, renderSequence: recipeDataMessage.renderSequence, previewSequence: 1,
                removedObjectApiNames: ['Opportunity', 'OpportunityLineItem', 'Case'], removedFields: [], outOfRunObjectApiNames: []
            });

            const [fromBranch, fromNames] = previews();
            const { branchStart, ...fromBranchWithoutStart } = fromBranch;
            expect(branchStart).toBeDefined();
            expect(fromBranchWithoutStart).toEqual(fromNames);

        });

        it('follows the reader\'s marks: an object marked shared is kept with every branch', async () => {

            markShared(['Opportunity']);
            const recipeDataMessage = await openAndDraw();

            // BRANCHES ARE NOW OpportunityLineItem, Claim__c, Case
            await customizeFromBranch(recipeDataMessage.renderSequence, { branchIndex: 0 });

            expect(lastPosted('customTreecipePreview').branchStart.removedObjectApiNames).toEqual(['Claim__c', 'Case']);

        });

        it('keeps the parent of a shared object that is in another branch, so the branch is not cut off the tree', async () => {

            markShared(['Opportunity'], ['Account']);
            const recipeDataMessage = await openAndDraw();

            // BRANCHES ARE NOW Account (WITH Claim__c AND Case) AND OpportunityLineItem
            await customizeFromBranch(recipeDataMessage.renderSequence, { branchIndex: 1 });

            const preview = lastPosted('customTreecipePreview');
            expect(preview.branchStart.removedObjectApiNames).toEqual(['Claim__c', 'Case']);
            expect(preview.keptObjectCount).toBe(3);
            expect(preview.objectSelection.exclusions.map((exclusion: any) => [exclusion.objectApiName, exclusion.kind])).toEqual([['Claim__c', 'excluded'], ['Case', 'excluded']]);

        });

        it('names every object a count held for the selected org found empty, kept or removed, and none the count did not read', async () => {

            const findHeldCounts = jest.spyOn(RecipeCockpitBranchHeatRun, 'findHeldCounts').mockReturnValue({
                orgUsername: 'qa@acme.example',
                orgLabel: 'qa · qa@acme.example',
                heatCounts: {
                    rootObjectApiName: 'Account', whereClause: '', isRootSampled: false, sampledRootCount: 2, rootValueFields: [], isCancelled: false,
                    objectCounts: [
                        { objectApiName: 'Account', status: 'counted', recordCount: 2, isUnderPartialSet: false, rootPositions: [0, 1], isRootSetPartial: false },
                        { objectApiName: 'Opportunity', status: 'counted', recordCount: 0, isUnderPartialSet: false, rootPositions: [], isRootSetPartial: false },
                        { objectApiName: 'OpportunityLineItem', status: 'notUnderRoot' },
                        { objectApiName: 'Claim__c', status: 'counted', recordCount: 0, isUnderPartialSet: false, rootPositions: [], isRootSetPartial: false },
                        { objectApiName: 'Case', status: 'failed', failureReason: 'INSUFFICIENT_ACCESS' }
                    ]
                }
            } as ReturnType<typeof RecipeCockpitBranchHeatRun.findHeldCounts>);
            const recipeDataMessage = await openAndDraw();

            await customizeFromBranch(recipeDataMessage.renderSequence);

            expect(lastPosted('customTreecipePreview').branchStart).toEqual({
                removedObjectApiNames: ['Opportunity', 'OpportunityLineItem', 'Case'],
                noRecordObjectApiNames: ['Opportunity', 'Claim__c'],
                noRecordOrgLabel: 'qa · qa@acme.example'
            });
            // ASKED FOR THE COUNTS UNDER THE TREE'S COUNT ROOT
            expect(findHeldCounts.mock.calls.at(-1)?.[2]).toBe('Account');

        });

        it('asks for the counts under the root the reader chose with "Count from here", not the marks\' root (#797)', async () => {

            jest.spyOn(RecipeCockpitBranchHeatRun, 'findChosenCountRoot').mockReturnValue('Opportunity');
            const findHeldCounts = jest.spyOn(RecipeCockpitBranchHeatRun, 'findHeldCounts').mockReturnValue(undefined);
            const recipeDataMessage = await openAndDraw();

            await customizeFromBranch(recipeDataMessage.renderSequence);

            expect(findHeldCounts.mock.calls.at(-1)?.[2]).toBe('Opportunity');

        });

    });

    describe('with field counts (#769)', () => {

        const HELD_COUNTS = {
            orgUsername: 'qa@acme.example',
            orgLabel: 'qa · qa@acme.example',
            heatCounts: {
                rootObjectApiName: 'Account', whereClause: '', isRootSampled: false, sampledRootCount: 2, rootValueFields: [], isCancelled: false, readRecordsByObjectApiName: new Map(),
                objectCounts: [
                    { objectApiName: 'Account', status: 'counted', recordCount: 2, isUnderPartialSet: false, rootPositions: [0, 1], isRootSetPartial: false },
                    { objectApiName: 'Claim__c', status: 'counted', recordCount: 3, isUnderPartialSet: false, rootPositions: [0], isRootSetPartial: false }
                ]
            }
        } as ReturnType<typeof RecipeCockpitBranchHeatRun.findHeldCounts>;
        const counted = (fieldApiName: string, filledCount: number) => ({ fieldApiName, status: 'counted' as const, filledCount });
        const holdFieldCounts = (objectCounts: unknown[]) => {
            jest.spyOn(RecipeCockpitBranchHeatRun, 'findHeldCounts').mockReturnValue(HELD_COUNTS);
            return jest.spyOn(RecipeCockpitBranchFieldHeatRun, 'findHeldFieldCounts').mockReturnValue({
                heldCounts: HELD_COUNTS!,
                objectCountsByApiName: new Map((objectCounts as { objectApiName: string }[]).map(objectCount => [objectCount.objectApiName, objectCount])) as any
            });
        };

        it('starts without each field no counted record fills, but keeps required fields, the branch\'s lookups and every field of a removed object', async () => {

            holdFieldCounts([
                { objectApiName: 'Account', status: 'counted', recordCount: 2, isUnderPartialSet: false, fieldCounts: [counted('Name', 0), counted('Type', 0)] },
                { objectApiName: 'Claim__c', status: 'counted', recordCount: 3, isUnderPartialSet: false, fieldCounts: [counted('Summary__c', 0), counted('Account__c', 0)] },
                { objectApiName: 'Case', status: 'counted', recordCount: 4, isUnderPartialSet: false, fieldCounts: [counted('Subject', 0)] }
            ]);
            const recipeDataMessage = await openAndDraw();

            await customizeFromBranch(recipeDataMessage.renderSequence);

            const preview = lastPosted('customTreecipePreview');
            // Account.Name IS REQUIRED BY SALESFORCE; Claim__c.Account__c TIES THE BRANCH TO ITS KEPT PARENT; Case IS REMOVED WHOLE
            expect(preview.branchStart).toMatchObject({
                removedFields: [{ objectApiName: 'Account', fieldApiName: 'Type' }, { objectApiName: 'Claim__c', fieldApiName: 'Summary__c' }],
                emptyFieldOrgLabel: 'qa · qa@acme.example'
            });
            // THE PREVIEW IS THE CARD'S OWN FOR THAT REMOVAL, AS FOR A READER'S ✕
            const excludedFields = Object.fromEntries(preview.fieldSelection.objects.map((objectFieldSelection: any) => [objectFieldSelection.objectApiName, objectFieldSelection.excludedFieldApiNames]));
            expect(excludedFields).toMatchObject({ Account: ['Type'], Claim__c: ['Summary__c'] });

        });

        it('keeps every field of an object with no records, and a field the count did not read as counted', async () => {

            holdFieldCounts([
                { objectApiName: 'Claim__c', status: 'counted', recordCount: 0, isUnderPartialSet: false, fieldCounts: [] },
                { objectApiName: 'Account', status: 'counted', recordCount: 2, isUnderPartialSet: false, fieldCounts: [{ fieldApiName: 'Type', status: 'notReadable', reason: 'hidden' }] }
            ]);
            const recipeDataMessage = await openAndDraw();

            await customizeFromBranch(recipeDataMessage.renderSequence);

            expect(lastPosted('customTreecipePreview').branchStart.removedFields).toEqual([]);

        });

        it('leaves out a field the card locks, as its ✕ would be off', async () => {

            holdFieldCounts([{ objectApiName: 'Account', status: 'counted', recordCount: 2, isUnderPartialSet: false, fieldCounts: [counted('Type', 0)] }]);
            const buildCustomTreecipeTree = RecipeCockpitCustomTreecipeHost.buildCustomTreecipeTree.bind(RecipeCockpitCustomTreecipeHost);
            jest.spyOn(RecipeCockpitCustomTreecipeHost, 'buildCustomTreecipeTree').mockImplementation((...buildArguments) => {
                const customTree = buildCustomTreecipeTree(...buildArguments);
                return { ...customTree, fieldSelection: { objects: [{ objectApiName: 'Account', excludedFieldApiNames: [], lockedFields: [{ fieldApiName: 'Type', reason: 'locked' }] }] } };
            });
            const recipeDataMessage = await openAndDraw();

            await customizeFromBranch(recipeDataMessage.renderSequence);

            expect(lastPosted('customTreecipePreview').branchStart.removedFields).toEqual([]);

        });

        it('without field counts says nothing of fields', async () => {

            jest.spyOn(RecipeCockpitBranchHeatRun, 'findHeldCounts').mockReturnValue(HELD_COUNTS);
            const recipeDataMessage = await openAndDraw();

            await customizeFromBranch(recipeDataMessage.renderSequence);

            expect(lastPosted('customTreecipePreview').branchStart.removedFields).toBeUndefined();

        });

    });

    describe('is refused, and answers nothing, for', () => {

        it.each([
            ['a branch index the tree has no branch at', { branchIndex: 3 }],
            ['a negative index', { branchIndex: -1 }],
            ['an index that is not a whole number', { branchIndex: 1.5 }],
            ['an index sent as text', { branchIndex: '1' }],
            ['no index', { branchIndex: undefined }],
            ['a card the model did not draw', { treeKey: 'Another-Tree' }],
            ['a preview sequence that is not a number', { previewSequence: 'first' }]
        ])('%s', async (_case, overrides) => {

            const recipeDataMessage = await openAndDraw();

            await customizeFromBranch(recipeDataMessage.renderSequence, overrides);

            expect(previews()).toEqual([]);

        });

        it('an index from a render that is no longer on screen', async () => {

            const recipeDataMessage = await openAndDraw();

            await customizeFromBranch(recipeDataMessage.renderSequence - 1);
            await customizeFromBranch(recipeDataMessage.renderSequence + 1);

            expect(previews()).toEqual([]);

        });

        it('an index that was a branch before a mark joined the branches', async () => {

            // Account MARKED NOT SHARED: THE WHOLE TREE IS ONE BRANCH
            markShared([], ['Account']);
            const recipeDataMessage = await openAndDraw();

            await customizeFromBranch(recipeDataMessage.renderSequence);

            expect(previews()).toEqual([]);

        });

        it('names the panel adds: only the index is read', async () => {

            const recipeDataMessage = await openAndDraw();

            await customizeFromBranch(recipeDataMessage.renderSequence, { removedObjectApiNames: ['Account'], removedFields: 'all', outOfRunObjectApiNames: ['Claim__c'] });

            expect(lastPosted('customTreecipePreview').branchStart.removedObjectApiNames).toEqual(['Opportunity', 'OpportunityLineItem', 'Case']);
            expect(lastPosted('customTreecipePreview').outOfRunExclusions).toEqual([]);

        });

    });

    it('the executor plans again: an action whose branch or card is gone by then answers nothing', async () => {

        await openAndDraw();
        const cockpitPanel = RecipeCockpitService.recipeCockpitPanel as vscode.WebviewPanel;

        await RecipeCockpitCustomTreecipeHost.executePanelAction(RecipeCockpitService, cockpitPanel, { kind: 'previewCustomTreecipeFromBranch', treeKey: TREE_KEY, previewSequence: 1, branchIndex: 3 });
        await RecipeCockpitCustomTreecipeHost.executePanelAction(RecipeCockpitService, cockpitPanel, { kind: 'previewCustomTreecipeFromBranch', treeKey: 'Another-Tree', previewSequence: 1, branchIndex: 0 });
        expect(previews()).toEqual([]);

        await RecipeCockpitCustomTreecipeHost.executePanelAction(RecipeCockpitService, cockpitPanel, { kind: 'previewCustomTreecipeFromBranch', treeKey: TREE_KEY, previewSequence: 1, branchIndex: 0 });
        expect(previews().map(preview => preview.branchStart.removedObjectApiNames)).toEqual([['Claim__c', 'Case']]);

    });

    describe('Save as new Treecipe from a branch\'s removal', () => {

        const saveClaimBranch = async (extraSaveFields: Record<string, unknown> = {}) => {
            const recipeDataMessage = await openAndDraw();
            await customizeFromBranch(recipeDataMessage.renderSequence);
            // WHAT THE MODAL POSTS ON SAVE: THE NAMES THE ANSWER GAVE IT
            await receivedMessageHandler({
                command: 'saveCustomTreecipe', treeKey: TREE_KEY, renderSequence: recipeDataMessage.renderSequence, name: 'Claims',
                removedObjectApiNames: lastPosted('customTreecipePreview').branchStart.removedObjectApiNames, removedFields: [], outOfRunObjectApiNames: [],
                ...extraSaveFields
            });
        };
        const customFolderPath = (runFolderName: string) => path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', runFolderName, `custom-${TREE_KEY}`);

        describe('with the branch the modal was opened from (#810)', () => {

            const runFolderName = `recipe-${RUN_TIMESTAMP}`;

            it('records the branch\'s object in customTreecipe.json, so a data set made from the tree reads as from a branch', async () => {

                await saveClaimBranch({ fromBranchIndex: CLAIM_BRANCH_INDEX });

                const definition = RecipeCockpitCustomTreecipe.readDefinition(fs.readFileSync(path.join(customFolderPath(runFolderName), 'customTreecipe.json'), 'utf8'));
                expect(definition?.branchRootObjectApiName).toBe('Claim__c');

                const isBranchTree = RecipeCockpitTreeHistory.buildBranchTreeReader(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes'), () => true);
                expect([isBranchTree(runFolderName, `custom-${TREE_KEY}`), isBranchTree(runFolderName, TREE_KEY), isBranchTree('recipe-none', `custom-${TREE_KEY}`)]).toEqual([true, false, false]);
                // A FILE OUTSIDE THE WORKSPACE IS NEVER READ
                expect(RecipeCockpitTreeHistory.buildBranchTreeReader(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes'), () => false)(runFolderName, `custom-${TREE_KEY}`)).toBe(false);

            });

            it.each([
                ['an index that is no branch of the tree', 99],
                ['an index that is not a number', 'Claim__c']
            ])('saves nothing for %s', async (_case, fromBranchIndex) => {

                await saveClaimBranch({ fromBranchIndex: fromBranchIndex });

                expect(fs.existsSync(customFolderPath(runFolderName))).toBe(false);

            });

            it('reads a branch name that is no api name in the file as no branch', async () => {

                await saveClaimBranch({ fromBranchIndex: CLAIM_BRANCH_INDEX });
                const savedDefinition = JSON.parse(fs.readFileSync(path.join(customFolderPath(runFolderName), 'customTreecipe.json'), 'utf8'));
                const readWithBranch = (branchRootObjectApiName: unknown) => RecipeCockpitCustomTreecipe.readDefinition(JSON.stringify({ ...savedDefinition, branchRootObjectApiName: branchRootObjectApiName }));

                expect(readWithBranch('Claim__c')?.branchRootObjectApiName).toBe('Claim__c');
                expect(readWithBranch('../Claim')).toMatchObject({ sourceTreeFolderName: TREE_KEY });
                expect(readWithBranch('../Claim')).not.toHaveProperty('branchRootObjectApiName');
                expect(readWithBranch(7)).not.toHaveProperty('branchRootObjectApiName');

            });

        });

        const readSaved = (runFolderName: string, recipePrefix: string) => {
            const sourceRecipeText = fs.readFileSync(path.join(treeFolderPath(runFolderName), `${recipePrefix}--${TREE_KEY}-${RUN_TIMESTAMP}.yml`), 'utf8');
            const customFolderPath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', runFolderName, `custom-${TREE_KEY}`);
            const customFileNames = fs.readdirSync(customFolderPath).sort();
            return {
                sourceLines: sourceRecipeText.split('\n'),
                customFileNames: customFileNames,
                customRecipeText: fs.readFileSync(path.join(customFolderPath, customFileNames[1]), 'utf8'),
                definitionText: fs.readFileSync(path.join(customFolderPath, 'customTreecipe.json'), 'utf8')
            };
        };

        // AFTER THE FILTER'S OWN FIRST LINE, EVERY LINE OF THE COPY IS A LINE OF THE SOURCE, BYTE FOR BYTE AND IN THE SOURCE'S ORDER
        const expectKeptLinesFromSource = (customRecipeText: string, sourceLines: string[]) => {
            const [filterHeaderLine, ...keptLines] = customRecipeText.split('\n');
            expect(filterHeaderLine).toBe('# Recipe Cockpit -- a filtered copy of this tree\'s recipe, leaving out: Opportunity, OpportunityLineItem, Case');
            let sourceLineIndex = 0;
            keptLines.forEach(customLine => {
                const foundAt = sourceLines.indexOf(customLine, sourceLineIndex);
                expect([customLine, foundAt !== -1]).toEqual([customLine, true]);
                sourceLineIndex = foundAt + 1;
            });
        };

        it.each([
            ['a snowfakery recipe', 'recipe', false],
            ['a faker-js recipe', 'recipe-fakerjs', true]
        ])('writes %s of the shared object and the branch, its kept lines byte-identical to the source', async (_case, recipePrefix, isFakerJs) => {

            if ( isFakerJs ) { makeFakerJsRun(); }
            const runFolderName = `${recipePrefix}-${RUN_TIMESTAMP}`;
            const sourceBefore = fs.readFileSync(path.join(treeFolderPath(runFolderName), `${recipePrefix}--${TREE_KEY}-${RUN_TIMESTAMP}.yml`));

            await saveClaimBranch();

            const saved = readSaved(runFolderName, recipePrefix);
            expect(saved.customFileNames[0]).toBe('customTreecipe.json');
            expect(saved.customFileNames[1]).toMatch(new RegExp(`^${recipePrefix}--custom-${TREE_KEY}-`));
            expect([...saved.customRecipeText.matchAll(/- object: (\w+)/g)].map(objectMatch => objectMatch[1])).toEqual(['Account', 'Claim__c']);
            expectKeptLinesFromSource(saved.customRecipeText, saved.sourceLines);
            expect(fs.readFileSync(path.join(treeFolderPath(runFolderName), `${recipePrefix}--${TREE_KEY}-${RUN_TIMESTAMP}.yml`))).toEqual(sourceBefore);

            // THE FILE FORMAT IS #677's: THE SAME KEYS, THE SAME VERSION, THE REMOVAL AS THE NAMES A READER'S ✕ WOULD HAVE STORED
            const storedDefinition = JSON.parse(saved.definitionText);
            expect(Object.keys(storedDefinition).sort()).toEqual(['name', 'originalTreeFolderName', 'outOfRunObjectApiNames', 'removedFields', 'removedObjectApiNames', 'savedAt', 'sourceRecipeFileName', 'sourceRunFolderName', 'sourceTreeFolderName', 'version']);
            expect(storedDefinition.version).toBe(RECIPE_COCKPIT_CUSTOM_TREECIPE_VERSION);
            expect(RecipeCockpitCustomTreecipe.readDefinition(saved.definitionText)).toMatchObject({
                sourceTreeFolderName: TREE_KEY,
                removedObjectApiNames: ['Opportunity', 'OpportunityLineItem', 'Case'],
                removedFields: [],
                name: 'Claims'
            });

        });

    });

});
