import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

jest.mock('vscode', () => ({
    window: { createWebviewPanel: jest.fn(), withProgress: jest.fn(), showWarningMessage: jest.fn(), showQuickPick: jest.fn() },
    commands: { executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    ProgressLocation: { Notification: 15 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import { RecipeCockpitService } from '../RecipeCockpitService';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RecipeCockpitDrawnModel } from '../RecipeCockpitDrawnModel';
import {
    IRecipeCockpitPanelState,
    IRecipeCockpitRecipeViewModel
} from '../RecipeCockpitViewModel';
import {
    RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_REMOVE_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_SAVE_LABEL
} from '../RecipeCockpitSelfReferenceConstants';
import { VSCodeWorkspaceService } from '../../VSCodeWorkspace/VSCodeWorkspaceService';
import { RecipeYamlScalar } from '../../RecipeYamlScalar/RecipeYamlScalar';
import { RelationshipService } from '../../RelationshipService/RelationshipService';
import {
    ISelfReferenceRequest,
    RecipeSelfReferenceLayout,
    RecipeSelfReferenceWriter,
    RecipeSelfReferenceWriteResult
} from '../../RecipeWriter/RecipeSelfReferenceWriter';
import { answerInPanelConfirmationsThroughWarningMock } from './RecipeCockpitConfirmationAnswers';
import { runPanelScript } from './RecipeCockpitPanelHarness';
import {
    RECIPE_COCKPIT_SELF_REFERENCE_CHOOSE_FRIENDS_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_EDIT_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_NO_FRIENDS_NOTE,
    RECIPE_COCKPIT_SELF_REFERENCE_SAME_STRUCTURE_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_SET_UP_LABEL
} from '../RecipeCockpitSelfReferenceConstants';

/*
    "Set up self-reference" (#733) on both backends: the model offers the button for an object with
    a lookup to itself, the panel draws it after the count box and opens the modal, the router
    admits only what the confirmed-drawn model offered, and the executor confirms, writes through
    RecipeSelfReferenceWriter and reloads. The
    lines the writer writes are held in RecipeSelfReferenceWriter.test.ts; here the file is
    compared with what the writer gives for the request the host must have built.

    The tree is Account (ParentId looks up Account), Contact and Opportunity (each AccountId looks
    up Account).
*/

const TODO = '### TODO -- REFERENCE ID REQUIRED';
const TREE_OBJECTS = ['Account', 'Contact', 'Opportunity'];
const TREE_KEY = RelationshipService.buildRecipeTreeFolderName(TREE_OBJECTS);
const COPY_NICKNAME = 'Account_child_NickName';

const NESTED_RECIPE = [
    '# Relationship Tree: RelationshipTree_1',
    '',
    '# Account (Parents: Account | Children: Account, Contact, Opportunity)',
    '- object: Account',
    '  nickname: Account_NickName',
    '  count: 3',
    '  fields:',
    '    Name: ${{ faker.company.name() }}',
    `    ParentId: ${TODO} -- Account`,
    '  friends:',
    '    # Contact (Parents: Account)',
    '    - object: Contact',
    '      nickname: Contact_NickName',
    '      count: 2',
    '      fields:',
    '        LastName: ${{ faker.person.lastName() }}',
    '        AccountId: Account_NickName',
    '    # Opportunity (Parents: Account)',
    '    - object: Opportunity',
    '      nickname: Opportunity_NickName',
    '      count: 1',
    '      fields:',
    '        Name: ${{ faker.commerce.productName() }}',
    '        AccountId: Account_NickName',
    ''
].join('\n');

const FLAT_RECIPE = [
    '# Relationship Tree: RelationshipTree_1',
    '',
    '# Account (Children: Account, Contact, Opportunity)',
    '',
    '- object: Account',
    '  nickname: Account_NickName',
    '  count: 3',
    '  fields:',
    '    Name: ${{fake.company}}',
    `    ParentId: ${TODO}`,
    '',
    '# Contact (Parents: Account)',
    '',
    '- object: Contact',
    '  nickname: Contact_NickName',
    '  count: 2',
    '  fields:',
    '    LastName: ${{fake.last_name}}',
    `    AccountId: ${TODO}`,
    '',
    '# Opportunity (Parents: Account)',
    '',
    '- object: Opportunity',
    '  nickname: Opportunity_NickName',
    '  count: 1',
    '  fields:',
    '    Name: ${{fake.catch_phrase}}',
    `    AccountId: ${TODO}`,
    ''
].join('\n');

const buildWrapperField = (objectApiName: string, fieldApiName: string, fieldType: string) => ({
    objectName: objectApiName, fieldName: fieldApiName, fieldLabel: fieldApiName, type: fieldType, recipeValue: fieldType === 'Lookup' ? TODO : ''
});

const buildObjectsWrapper = (accountParents: Record<string, string[]> = { Account: ['ParentId'] }) => ({
    ObjectToObjectInfoMap: {
        Account: {
            Fields: [buildWrapperField('Account', 'Name', 'Text'), buildWrapperField('Account', 'ParentId', 'Lookup')],
            RelationshipDetail: { level: 0, parentObjectToFieldReferences: accountParents }
        },
        Contact: {
            Fields: [buildWrapperField('Contact', 'LastName', 'Text'), buildWrapperField('Contact', 'AccountId', 'Lookup')],
            RelationshipDetail: { level: 1, parentObjectToFieldReferences: { Account: ['AccountId'] } }
        },
        Opportunity: {
            Fields: [buildWrapperField('Opportunity', 'Name', 'Text'), buildWrapperField('Opportunity', 'AccountId', 'Lookup')],
            RelationshipDetail: { level: 1, parentObjectToFieldReferences: { Account: ['AccountId'] } }
        }
    },
    RecipeFiles: [{ objects: TREE_OBJECTS }]
});

const CONTACT = { objectApiName: 'Contact', nickname: 'Contact_NickName' };
const OPPORTUNITY = { objectApiName: 'Opportunity', nickname: 'Opportunity_NickName' };
const ACCOUNT_NAMES = { treeKey: TREE_KEY, objectApiName: 'Account', objectNickname: 'Account_NickName' };
const SAVE_BOTH_MESSAGE = { command: 'saveSelfReference', ...ACCOUNT_NAMES, friends: [CONTACT, OPPORTUNITY] };
const REMOVE_MESSAGE = { command: 'removeSelfReference', ...ACCOUNT_NAMES };
const NOTHING_RUNS = { kind: 'postWireLookupState', hostMessage: { command: 'wireLookupState', isRunning: false } };

const BACKENDS: ReadonlyArray<[string, RecipeSelfReferenceLayout, string, string, string]> = [
    ['faker-js', 'nested', 'recipe-fakerjs-2026-10-01T00-00-00', 'recipe-fakerjs', NESTED_RECIPE],
    ['snowfakery', 'flat', 'recipe-2026-10-01T00-00-00', 'recipe', FLAT_RECIPE]
];

const expectWritten = (writeResult: RecipeSelfReferenceWriteResult): string => {
    if ( 'refusal' in writeResult ) {
        throw new Error(writeResult.refusal.message);
    }
    return writeResult.recipeText;
};

answerInPanelConfirmationsThroughWarningMock();

describe.each(BACKENDS)('RecipeCockpitService, a self-reference in a %s recipe (#733)', (_backendName, layout, runFolderName, recipePrefix, recipeText) => {

    let workspaceRoot: string;
    let recipeFilePath: string;
    let objectsWrapperFilePath: string;

    const buildRequest = (friends: { objectApiName: string; nickname: string }[]): ISelfReferenceRequest => ({
        layout: layout,
        objectApiName: 'Account',
        objectNickname: 'Account_NickName',
        selfLookupFieldApiNames: ['ParentId'],
        friends: friends.map(friend => ({ ...friend, lookupFieldApiNames: ['AccountId'] }))
    });
    const setUpText = (friends: { objectApiName: string; nickname: string }[]) => expectWritten(RecipeSelfReferenceWriter.setUpSelfReference(recipeText, buildRequest(friends)));

    beforeEach(() => {

        workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-cockpit-self-reference-'));
        const runFolderPath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', runFolderName);
        fs.mkdirSync(path.join(runFolderPath, TREE_KEY), { recursive: true });
        objectsWrapperFilePath = path.join(runFolderPath, 'treecipeObjectsWrapper-2026-10-01T00-00-00.json');
        fs.writeFileSync(objectsWrapperFilePath, JSON.stringify(buildObjectsWrapper()));
        recipeFilePath = path.join(runFolderPath, TREE_KEY, `${recipePrefix}--${TREE_KEY}-2026-10-01T00-00-00.yml`);
        fs.writeFileSync(recipeFilePath, recipeText);

    });

    afterEach(() => {
        fs.rmSync(workspaceRoot, { recursive: true, force: true });
    });

    const loadModel = (): IRecipeCockpitRecipeViewModel => RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot);
    const findObject = (recipeViewModel: IRecipeCockpitRecipeViewModel, objectApiName: string) => recipeViewModel.objects.find(objectViewModel => objectViewModel.objectApiName === objectApiName);
    const findTree = (recipeViewModel: IRecipeCockpitRecipeViewModel) => recipeViewModel.trees.find(candidateTree => candidateTree.treeKey === TREE_KEY);

    const buildActivePanelState = (recipeViewModel = loadModel()): IRecipeCockpitPanelState => {
        const panelState = RecipeCockpitService.buildInitialPanelState(workspaceRoot);
        panelState.recipeDataMessage = { command: 'recipeData', recipe: recipeViewModel, renderSequence: 1 };
        panelState.pendingSelfReferenceTargets = RecipeCockpitDrawnModel.collectSelfReferenceTargets(recipeViewModel);
        panelState.selfReferenceTargets = panelState.pendingSelfReferenceTargets;
        return panelState;
    };

    describe('the model', () => {

        it('offers a set up on the object with a lookup to itself, listing each friend that looks up to it, and on no other object', () => {

            const recipeViewModel = loadModel();

            expect(findObject(recipeViewModel, 'Account').selfReference).toEqual({ friendChoices: [CONTACT, OPPORTUNITY] });
            expect(findObject(recipeViewModel, 'Contact')).not.toHaveProperty('selfReference');
            expect(findObject(recipeViewModel, 'Opportunity')).not.toHaveProperty('selfReference');
            expect(findTree(recipeViewModel).objects.filter(treeObject => treeObject.isSelfReferenceMember)).toEqual([]);

        });

        it('offers nothing when the run\'s metadata gives the object no lookup to itself', () => {

            fs.writeFileSync(objectsWrapperFilePath, JSON.stringify(buildObjectsWrapper({})));

            expect(findObject(loadModel(), 'Account')).not.toHaveProperty('selfReference');

        });

        it('reads a recipe that holds the copy as one to edit, ticks the friends the copy carries, and marks the copy and its friends so no row is drawn for them', () => {

            fs.writeFileSync(recipeFilePath, setUpText([OPPORTUNITY]));
            const recipeViewModel = loadModel();

            expect(findObject(recipeViewModel, 'Account').selfReference).toEqual({
                copyNickname: COPY_NICKNAME,
                friendChoices: [CONTACT, { ...OPPORTUNITY, isOnCopy: true }]
            });
            expect(findTree(recipeViewModel).objects.filter(treeObject => treeObject.isSelfReferenceMember).map(treeObject => [treeObject.objectApiName, treeObject.iterationNickname])).toEqual([
                ['Account', COPY_NICKNAME],
                ['Opportunity', 'Opportunity_child_NickName']
            ]);
            // THE ROWS THE CARD DRAWS ARE THE ONES IT DREW BEFORE THE SET UP
            expect(findTree(recipeViewModel).objects.filter(treeObject => !treeObject.isSelfReferenceMember).map(treeObject => treeObject.objectApiName)).toEqual(TREE_OBJECTS);

        });


        it('offers nothing on an object whose blocks cannot be told apart by nickname', () => {

            const accountBlockLines = layout === 'nested'
                ? ['- object: Account', '  nickname: Account_NickName', '  count: 1', '  fields:', '    Name: Second', `    ParentId: ${TODO} -- Account`, '']
                : ['', '- object: Account', '  nickname: Account_NickName', '  count: 1', '  fields:', '    Name: Second', `    ParentId: ${TODO}`, ''];
            fs.writeFileSync(recipeFilePath, `${recipeText.replace(/\n$/, '')}\n${accountBlockLines.join('\n')}`);

            const recipeViewModel = loadModel();

            expect(findObject(recipeViewModel, 'Account').hasIndistinctOccurrences).toBe(true);
            expect(findObject(recipeViewModel, 'Account')).not.toHaveProperty('selfReference');
            expect(RecipeCockpitDrawnModel.collectSelfReferenceTargets(recipeViewModel).size).toBe(0);

        });

        it('keeps the row of another block of a friend\'s object that the person wrote, which is no part of the self-reference', () => {

            const ownContactBlock = layout === 'nested'
                ? ['    - object: Contact', '      nickname: Contact_Mine', '      count: 1', '      fields:', '        LastName: Mine', '        AccountId: Account_NickName']
                : ['', '- object: Contact', '  nickname: Contact_Mine', '  count: 1', '  fields:', '    LastName: Mine', `    AccountId: ${TODO}`];
            const withOwnBlock = layout === 'nested'
                ? recipeText.replace('    # Opportunity (Parents: Account)\n', `${ownContactBlock.join('\n')}\n    # Opportunity (Parents: Account)\n`)
                : `${recipeText.replace(/\n$/, '')}\n${ownContactBlock.join('\n')}\n`;
            const setUpWithOwnBlock = expectWritten(RecipeSelfReferenceWriter.setUpSelfReference(withOwnBlock, buildRequest([OPPORTUNITY])));
            fs.writeFileSync(recipeFilePath, setUpWithOwnBlock);

            const treeObjects = findTree(loadModel()).objects;

            expect(treeObjects.filter(treeObject => treeObject.isSelfReferenceMember).map(treeObject => treeObject.iterationNickname)).toEqual([COPY_NICKNAME, 'Opportunity_child_NickName']);
            expect(treeObjects.filter(treeObject => treeObject.iterationNickname === 'Contact_Mine' && !treeObject.isSelfReferenceMember)).toHaveLength(1);

        });

    });

    describe('the panel script', () => {

        const renderModel = (recipe = loadModel()) => {
            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 1 });
            panel.expandAllTrees();
            return panel;
        };
        const headerOf = (objectElement: any) => objectElement.children[0];
        const selfReferenceButtonsOf = (panel: any, objectElement: any) => panel.findAll(headerOf(objectElement), 'treeSelfReference');
        const accountButtonOf = (panel: any) => selfReferenceButtonsOf(panel, panel.objectElements()[0])[0];
        const dialogsOf = (panel: any) => panel.findAll(panel.cockpitDialogHostElement, 'selfReferenceDialog');
        const openDialog = (panel: any) => {
            accountButtonOf(panel).dispatch('click');
            return dialogsOf(panel)[0];
        };
        const radiosOf = (panel: any) => panel.findAll(dialogsOf(panel)[0], 'confirmModeRadio');
        const checksOf = (panel: any) => panel.findAll(dialogsOf(panel)[0], 'selfReferenceFriendCheck');
        const friendLabelsOf = (panel: any) => panel.findAll(dialogsOf(panel)[0], 'selfReferenceFriendLabel').map((element: any) => element.textContent);
        const pressNamed = (panel: any, className: string) => panel.findAll(dialogsOf(panel)[0], className)[0].dispatch('click');
        const postedSelfReferenceMessages = (panel: any) => panel.postedHostMessages.filter((hostMessage: any) => /SelfReference$/.test(hostMessage.command));

        it('draws "Set up self-reference" right after the count box of the object with a self-lookup, and on no other row', () => {

            const panel = renderModel();
            const [accountElement, contactElement, opportunityElement] = panel.objectElements();
            const accountButton = accountButtonOf(panel);
            const headerChildren = headerOf(accountElement).children;

            expect(accountButton.textContent).toBe(RECIPE_COCKPIT_SELF_REFERENCE_SET_UP_LABEL);
            expect(accountButton.attributes['aria-label']).toBe('Set up self-reference for Account · Account_NickName');
            expect(panel.findAll(headerChildren[headerChildren.indexOf(accountButton) - 1], 'treeRecordCountButton')).toHaveLength(1);
            expect(selfReferenceButtonsOf(panel, contactElement)).toEqual([]);
            expect(selfReferenceButtonsOf(panel, opportunityElement)).toEqual([]);

        });

        it('draws no button when the metadata gives the object no lookup to itself', () => {

            fs.writeFileSync(objectsWrapperFilePath, JSON.stringify(buildObjectsWrapper({})));
            const panel = renderModel();

            expect(panel.findAll(panel.cockpitBodyElement, 'treeSelfReference')).toEqual([]);

        });

        it('opens a modal on "Use the same structure", lists the friends the copy will get, and Save posts every one of them by name', () => {

            const panel = renderModel();
            const dialogElement = openDialog(panel);

            expect(dialogElement.attributes.role).toBe('dialog');
            expect(dialogElement.attributes['aria-modal']).toBe('true');
            expect(panel.findAll(dialogElement, 'confirmTitle')[0].textContent).toBe('Set up self-reference: Account · Account_NickName');
            expect(radiosOf(panel).map((radio: any) => [radio.attributes['aria-label'], radio.attributes['aria-checked']])).toEqual([
                [RECIPE_COCKPIT_SELF_REFERENCE_SAME_STRUCTURE_LABEL, 'true'],
                [RECIPE_COCKPIT_SELF_REFERENCE_CHOOSE_FRIENDS_LABEL, 'false']
            ]);
            expect(friendLabelsOf(panel)).toEqual(['Contact · Contact_NickName', 'Opportunity · Opportunity_NickName']);
            expect(checksOf(panel)).toEqual([]);
            expect(panel.findAll(dialogElement, 'selfReferenceRemove')).toEqual([]);
            expect(panel.cockpitBodyElement.attributes.inert).toBe('');
            expect(panel.cockpitFeatureFlagsElement.attributes.inert).toBe('');
            expect(panel.activeElement()).toBe(panel.findAll(dialogElement, 'selfReferenceSave')[0]);

            pressNamed(panel, 'selfReferenceSave');

            expect(postedSelfReferenceMessages(panel)).toEqual([{ command: 'saveSelfReference', ...ACCOUNT_NAMES, friends: [CONTACT, OPPORTUNITY] }]);
            expect(dialogsOf(panel)).toEqual([]);
            expect(panel.cockpitBodyElement.attributes).not.toHaveProperty('inert');

            // ONE RECIPE WRITE AT A TIME: THE BUTTON OPENS NOTHING UNTIL THE HOST SAYS THE WRITE ENDED
            accountButtonOf(panel).dispatch('click');
            expect(dialogsOf(panel)).toEqual([]);
            panel.postToPanel({ command: 'wireLookupState', isRunning: false });
            accountButtonOf(panel).dispatch('click');
            expect(dialogsOf(panel)).toHaveLength(1);

        });

        it('"Choose friends" draws each friend as a ticked checkbox, and Save posts only the ones left ticked', () => {

            const panel = renderModel();
            openDialog(panel);
            radiosOf(panel)[1].dispatch('click');

            expect(radiosOf(panel).map((radio: any) => radio.attributes['aria-checked'])).toEqual(['false', 'true']);
            expect(checksOf(panel).map((check: any) => [check.attributes.role, check.attributes['aria-label'], check.attributes['aria-checked']])).toEqual([
                ['checkbox', 'Contact · Contact_NickName', 'true'],
                ['checkbox', 'Opportunity · Opportunity_NickName', 'true']
            ]);

            checksOf(panel)[1].dispatch('click');

            expect(checksOf(panel).map((check: any) => check.attributes['aria-checked'])).toEqual(['true', 'false']);
            expect(panel.activeElement()).toBe(checksOf(panel)[1]);

            pressNamed(panel, 'selfReferenceSave');

            expect(postedSelfReferenceMessages(panel)).toEqual([{ command: 'saveSelfReference', ...ACCOUNT_NAMES, friends: [CONTACT] }]);

        });

        it('unticking a friend unticks what is nested under it', () => {

            const recipe = loadModel();
            findObject(recipe, 'Account').selfReference = {
                friendChoices: [
                    CONTACT,
                    { objectApiName: 'Case', nickname: 'Case_NickName', nestedUnderNickname: 'Contact_NickName' },
                    { objectApiName: 'Task', nickname: 'Task_NickName', nestedUnderNickname: 'Case_NickName' },
                    OPPORTUNITY
                ]
            };
            const panel = renderModel(recipe);
            openDialog(panel);
            radiosOf(panel)[1].dispatch('click');

            checksOf(panel)[0].dispatch('click');

            expect(checksOf(panel).map((check: any) => check.attributes['aria-checked'])).toEqual(['false', 'false', 'false', 'true']);

            pressNamed(panel, 'selfReferenceSave');

            expect(postedSelfReferenceMessages(panel)[0].friends).toEqual([OPPORTUNITY]);

        });

        it('says so when the object has no friend to copy, and still saves the copy alone', () => {

            const recipe = loadModel();
            findObject(recipe, 'Account').selfReference = { friendChoices: [] };
            const panel = renderModel(recipe);
            const dialogElement = openDialog(panel);

            expect(panel.findAll(dialogElement, 'selfReferenceNote').map((element: any) => element.textContent)).toEqual([RECIPE_COCKPIT_SELF_REFERENCE_NO_FRIENDS_NOTE]);

            pressNamed(panel, 'selfReferenceSave');

            expect(postedSelfReferenceMessages(panel)).toEqual([{ command: 'saveSelfReference', ...ACCOUNT_NAMES, friends: [] }]);

        });

        it('once the recipe holds the copy: no row for the copy or its friends, the button reads "Edit self-reference treecipe", and the modal opens on the friends it carries with Remove', () => {

            fs.writeFileSync(recipeFilePath, setUpText([OPPORTUNITY]));
            const panel = renderModel();

            expect(panel.objectElements().map((objectElement: any) => panel.objectNameOf(objectElement))).toEqual(TREE_OBJECTS);
            expect(accountButtonOf(panel).textContent).toBe(RECIPE_COCKPIT_SELF_REFERENCE_EDIT_LABEL);
            expect(accountButtonOf(panel).attributes['aria-label']).toBe('Edit self-reference treecipe for Account · Account_NickName');

            const dialogElement = openDialog(panel);

            expect(panel.findAll(dialogElement, 'confirmTitle')[0].textContent).toBe('Edit self-reference treecipe: Account · Account_NickName');
            expect(radiosOf(panel).map((radio: any) => radio.attributes['aria-checked'])).toEqual(['false', 'true']);
            expect(checksOf(panel).map((check: any) => [check.attributes['aria-label'], check.attributes['aria-checked']])).toEqual([
                ['Contact · Contact_NickName', 'false'],
                ['Opportunity · Opportunity_NickName', 'true']
            ]);

            pressNamed(panel, 'selfReferenceRemove');

            expect(postedSelfReferenceMessages(panel)).toEqual([{ command: 'removeSelfReference', ...ACCOUNT_NAMES }]);
            expect(dialogsOf(panel)).toEqual([]);

        });

        it('an edit whose copy carries every friend opens on "Use the same structure"', () => {

            fs.writeFileSync(recipeFilePath, setUpText([CONTACT, OPPORTUNITY]));
            const panel = renderModel();
            openDialog(panel);

            expect(radiosOf(panel).map((radio: any) => radio.attributes['aria-checked'])).toEqual(['true', 'false']);

        });

        it.each([
            ['Cancel', (panel: any) => pressNamed(panel, 'selfReferenceCancel')],
            ['Escape', (panel: any) => dialogsOf(panel)[0].dispatch('keydown', { key: 'Escape' })]
        ])('%s closes the modal, posts nothing and gives focus back to the button', (_description, dismiss) => {

            const panel = renderModel();
            openDialog(panel);

            dismiss(panel);

            expect(dialogsOf(panel)).toEqual([]);
            expect(postedSelfReferenceMessages(panel)).toEqual([]);
            expect(panel.cockpitBodyElement.attributes).not.toHaveProperty('inert');
            expect(panel.activeElement()).toBe(accountButtonOf(panel));

        });

        it('Tab stays inside the modal, and a new model closes it', () => {

            const panel = renderModel();
            const dialogElement = openDialog(panel);
            const [cancelElement] = panel.findAll(dialogElement, 'selfReferenceCancel');
            cancelElement.focus();

            dialogElement.dispatch('keydown', { key: 'Tab' });
            expect(panel.activeElement()).toBe(panel.findAll(dialogElement, 'confirmBody')[0]);
            dialogElement.dispatch('keydown', { key: 'Tab', shiftKey: true });
            expect(panel.activeElement()).toBe(cancelElement);

            panel.postToPanel({ command: 'recipeData', recipe: loadModel(), renderSequence: 2 });

            expect(dialogsOf(panel)).toEqual([]);
            expect(panel.cockpitBodyElement.attributes).not.toHaveProperty('inert');

        });

        it('draws no button from a selfReference out of shape, and leaves out a friend that is', () => {

            const recipe = loadModel();
            findObject(recipe, 'Account').selfReference = { friendChoices: 'Contact' } as any;
            const shapelessPanel = renderModel(recipe);
            expect(shapelessPanel.findAll(shapelessPanel.cockpitBodyElement, 'treeSelfReference')).toEqual([]);

            findObject(recipe, 'Account').selfReference = { friendChoices: [CONTACT, { objectApiName: 7, nickname: 'X' }, null] } as any;
            const panel = renderModel(recipe);
            openDialog(panel);
            expect(friendLabelsOf(panel)).toEqual(['Contact · Contact_NickName']);

        });

    });

    describe('routePanelMessage', () => {

        it('routes a save by names to the host-only recipe file and the friends the drawn model listed, never a path or lookup the message carries', () => {

            const forgedMessage = { ...SAVE_BOTH_MESSAGE, recipeFilePath: '/etc/passwd', isSetUp: false, friends: [{ ...CONTACT, lookupFieldApiNames: ['Evil__c'] }] };

            expect(RecipeCockpitService.routePanelMessage(forgedMessage, buildActivePanelState())).toEqual({
                kind: 'saveSelfReference',
                ...ACCOUNT_NAMES,
                recipeFilePath: recipeFilePath,
                isSetUp: true,
                friends: [CONTACT]
            });

        });

        it('routes a save with no friend ticked, and as an edit once the recipe holds the copy', () => {

            expect(RecipeCockpitService.routePanelMessage({ ...SAVE_BOTH_MESSAGE, friends: [] }, buildActivePanelState())).toMatchObject({ kind: 'saveSelfReference', isSetUp: true, friends: [] });

            fs.writeFileSync(recipeFilePath, setUpText([CONTACT]));
            expect(RecipeCockpitService.routePanelMessage(SAVE_BOTH_MESSAGE, buildActivePanelState())).toMatchObject({ kind: 'saveSelfReference', isSetUp: false, friends: [CONTACT, OPPORTUNITY] });
            expect(RecipeCockpitService.routePanelMessage(REMOVE_MESSAGE, buildActivePanelState())).toEqual({ kind: 'removeSelfReference', ...ACCOUNT_NAMES, recipeFilePath: recipeFilePath });

        });

        it.each([
            ['a friend the modal did not list', { friends: [{ objectApiName: 'Lead', nickname: 'Lead_NickName' }] }],
            ['a listed friend under another nickname', { friends: [{ ...CONTACT, nickname: 'Contact_Other' }] }],
            ['the same friend twice', { friends: [CONTACT, CONTACT] }],
            ['friends that are not a list', { friends: 'Contact' }],
            ['a friend that is not a record', { friends: ['Contact'] }],
            ['no friends at all', { friends: undefined }],
            ['an object with no self-lookup', { objectApiName: 'Contact', objectNickname: 'Contact_NickName' }],
            ['a nickname the row does not draw', { objectNickname: COPY_NICKNAME }],
            ['another card', { treeKey: 'Lead-ONLY' }],
            ['a name that is not a string', { objectApiName: ['Account'] }]
        ])('refuses %s', (_description, override) => {
            expect(RecipeCockpitService.routePanelMessage({ ...SAVE_BOTH_MESSAGE, ...override }, buildActivePanelState())).toEqual(NOTHING_RUNS);
        });

        it('refuses a remove while the recipe holds no copy, and everything until the panel has confirmed drawing the model', () => {

            expect(RecipeCockpitService.routePanelMessage(REMOVE_MESSAGE, buildActivePanelState())).toEqual(NOTHING_RUNS);

            const pendingPanelState = buildActivePanelState();
            pendingPanelState.selfReferenceTargets = new Map();
            expect(RecipeCockpitService.routePanelMessage(SAVE_BOTH_MESSAGE, pendingPanelState)).toEqual(NOTHING_RUNS);

            const emptyPanelState = buildActivePanelState();
            emptyPanelState.recipeDataMessage = undefined;
            expect(RecipeCockpitService.routePanelMessage(SAVE_BOTH_MESSAGE, emptyPanelState)).toEqual(NOTHING_RUNS);

        });

        it('shares the one recipe write with a wiring: nothing is routed while one runs', () => {

            const panelState = buildActivePanelState();
            panelState.wireLookupStateMessage = { command: 'wireLookupState', isRunning: true };

            expect(RecipeCockpitService.routePanelMessage(SAVE_BOTH_MESSAGE, panelState)).toBeUndefined();
            expect(RecipeCockpitService.routePanelMessage(REMOVE_MESSAGE, panelState)).toBeUndefined();

        });

    });

    describe('openRecipeCockpitPanel, the write', () => {

        let receivedMessageHandler: (panelMessage: any) => Promise<void>;
        let postedPanelMessages: any[];
        let showWarningMessageSpy: jest.SpyInstance;
        let showInformationMessageSpy: jest.SpyInstance;

        const confirmationMock = () => vscode.window.showWarningMessage as jest.Mock;
        const lastRenderSequence = () => [...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === 'recipeData')?.renderSequence;
        const lastModel = (): IRecipeCockpitRecipeViewModel => [...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === 'recipeData').recipe;
        const readRecipe = () => fs.readFileSync(recipeFilePath, 'utf-8');

        const confirmDrawn = async () => {
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            postedPanelMessages.length = 0;
        };
        const openRenderedCockpit = async () => {
            await RecipeCockpitService.openRecipeCockpitPanel(workspaceRoot);
            await receivedMessageHandler({ command: 'ready' });
            await confirmDrawn();
        };

        beforeEach(() => {

            postedPanelMessages = [];

            const fakeWebviewPanel = {
                reveal: jest.fn(),
                dispose: jest.fn(),
                onDidDispose: jest.fn().mockReturnValue({ dispose: jest.fn() }),
                webview: {
                    html: '',
                    postMessage: jest.fn().mockImplementation((hostMessage: any) => { postedPanelMessages.push(hostMessage); return Promise.resolve(true); }),
                    onDidReceiveMessage: jest.fn().mockImplementation((messageHandler: (panelMessage: any) => Promise<void>) => {
                        receivedMessageHandler = messageHandler;
                        return { dispose: jest.fn() };
                    })
                }
            };

            // THESE LIVE ON THE MODULE FACTORY RATHER THAN ON A SPY, SO restoreMocks DOES NOT REACH THEM
            (vscode.window.createWebviewPanel as jest.Mock).mockReset().mockImplementation(() => fakeWebviewPanel);
            confirmationMock().mockReset();

            jest.spyOn(VSCodeWorkspaceService, 'createStatusBarPhaseItem').mockImplementation(() => ({ text: '', dispose: jest.fn() }) as any);
            showWarningMessageSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
            showInformationMessageSpy = jest.spyOn(VSCodeWorkspaceService, 'showInformationMessage').mockImplementation(() => undefined);

            (RecipeCockpitService as any).recipeCockpitPanel = undefined;
            (RecipeCockpitService as any).recipeCockpitMessageSubscription = undefined;

        });

        it('sets up the copy with every friend, then changes its friends, then removes it and gives the file back byte for byte', async () => {

            confirmationMock().mockResolvedValue(RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_SAVE_LABEL);
            await openRenderedCockpit();

            await receivedMessageHandler(SAVE_BOTH_MESSAGE);

            const withBothText = setUpText([CONTACT, OPPORTUNITY]);
            expect(readRecipe()).toBe(withBothText);
            expect(readRecipe()).toContain(`nickname: ${COPY_NICKNAME}`);
            expect(readRecipe()).toContain('ParentId: Account_NickName');
            expect(readRecipe()).toContain(`AccountId: ${COPY_NICKNAME}`);

            const [setUpTitle, setUpOptions, setUpLabel] = confirmationMock().mock.calls[0];
            expect(setUpTitle).toBe('Set up a self-reference for Account (Account_NickName)?');
            expect(setUpOptions.inPanel).toBe(true);
            expect(setUpOptions.detail).toContain(path.basename(recipeFilePath));
            expect(setUpOptions.detail).toContain('ParentId set to Account_NickName');
            expect(setUpOptions.detail).toContain('Contact (Contact_NickName)');
            expect(setUpOptions.detail).toContain('Opportunity (Opportunity_NickName)');
            expect(setUpLabel).toBe(RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_SAVE_LABEL);
            expect(showInformationMessageSpy).toHaveBeenCalledWith(expect.stringContaining(`Set up the self-reference ${COPY_NICKNAME} under Account (Account_NickName)`));
            expect(showInformationMessageSpy).toHaveBeenCalledWith(expect.stringContaining('with Contact_child_NickName, Opportunity_child_NickName'));
            expect(postedPanelMessages.filter(hostMessage => hostMessage.command === 'wireLookupState').map(hostMessage => hostMessage.isRunning)).toEqual([true, false]);
            expect(postedPanelMessages.find(hostMessage => hostMessage.command === 'recipeData').focusTree).toEqual({ treeKey: TREE_KEY, tab: 'treecipe' });
            expect(findObject(lastModel(), 'Account').selfReference).toEqual({
                copyNickname: COPY_NICKNAME,
                friendChoices: [{ ...CONTACT, isOnCopy: true }, { ...OPPORTUNITY, isOnCopy: true }]
            });

            // EDIT: Opportunity UNTICKED, Contact KEPT AS IT IS
            await confirmDrawn();
            confirmationMock().mockClear();
            showInformationMessageSpy.mockClear();
            await receivedMessageHandler({ ...SAVE_BOTH_MESSAGE, friends: [CONTACT] });

            expect(readRecipe()).toBe(expectWritten(RecipeSelfReferenceWriter.editSelfReference(withBothText, buildRequest([CONTACT]))));
            expect(readRecipe()).not.toContain('Opportunity_child_NickName');
            const [editTitle, editOptions] = confirmationMock().mock.calls[0];
            expect(editTitle).toBe('Change the self-reference of Account (Account_NickName)?');
            expect(editOptions.detail).toContain('Friends removed');
            expect(editOptions.detail).toContain('Opportunity (Opportunity_NickName)');
            expect(showInformationMessageSpy).toHaveBeenCalledWith(expect.stringContaining('removed Opportunity_child_NickName'));

            // REMOVE: THE COPY AND THE FRIEND IT STILL CARRIES
            await confirmDrawn();
            confirmationMock().mockClear().mockResolvedValue(RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_REMOVE_LABEL);
            await receivedMessageHandler(REMOVE_MESSAGE);

            expect(readRecipe()).toBe(recipeText);
            const [removeTitle, removeOptions, removeLabel] = confirmationMock().mock.calls[0];
            expect(removeTitle).toBe('Remove the self-reference of Account (Account_NickName)?');
            expect(removeOptions.isDestructive).toBe(true);
            expect(removeOptions.detail).toContain('Contact (Contact_child_NickName)');
            expect(removeLabel).toBe(RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_REMOVE_LABEL);
            expect(showInformationMessageSpy).toHaveBeenCalledWith(expect.stringContaining(`Removed the self-reference ${COPY_NICKNAME}`));
            expect(findObject(lastModel(), 'Account').selfReference).toEqual({ friendChoices: [CONTACT, OPPORTUNITY] });
            expect(showWarningMessageSpy).not.toHaveBeenCalled();

        });

        it('sets up the copy alone when no friend is ticked', async () => {

            confirmationMock().mockResolvedValue(RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_SAVE_LABEL);
            await openRenderedCockpit();

            await receivedMessageHandler({ ...SAVE_BOTH_MESSAGE, friends: [] });

            expect(readRecipe()).toBe(setUpText([]));
            expect(findObject(lastModel(), 'Account').selfReference).toEqual({ copyNickname: COPY_NICKNAME, friendChoices: [CONTACT, OPPORTUNITY] });

        });

        it('on cancel writes nothing, reloads nothing and gives the buttons back', async () => {

            confirmationMock().mockResolvedValue(undefined);
            await openRenderedCockpit();

            await receivedMessageHandler(SAVE_BOTH_MESSAGE);

            expect(readRecipe()).toBe(recipeText);
            expect(postedPanelMessages).toEqual([{ command: 'wireLookupState', isRunning: true }, { command: 'wireLookupState', isRunning: false }]);
            expect(showInformationMessageSpy).not.toHaveBeenCalled();
            expect(showWarningMessageSpy).not.toHaveBeenCalled();

        });

        it('an edit that changes nothing asks nothing and writes nothing', async () => {

            const withContactText = setUpText([CONTACT]);
            fs.writeFileSync(recipeFilePath, withContactText);
            await openRenderedCockpit();

            await receivedMessageHandler({ ...SAVE_BOTH_MESSAGE, friends: [CONTACT] });

            expect(readRecipe()).toBe(withContactText);
            expect(confirmationMock()).not.toHaveBeenCalled();
            expect(showInformationMessageSpy).toHaveBeenCalledWith(expect.stringContaining('already carries exactly those friends, so nothing was written'));

        });

        it('an edit names, and asks before removing, a friend of the copy the modal no longer offers because its source lost its lookup', async () => {

            // Opportunity's OWN BLOCK LOSES ITS AccountId LINE; ITS COPY UNDER THE SELF-REFERENCE IS STILL IN THE RECIPE
            const withBothLines = setUpText([CONTACT, OPPORTUNITY]).split('\n');
            const opportunityNicknameIndex = withBothLines.findIndex(line => line.trim() === 'nickname: Opportunity_NickName');
            const opportunityLookupIndex = withBothLines.findIndex((line, lineIndex) => lineIndex > opportunityNicknameIndex && line.trim().startsWith('AccountId:'));
            withBothLines.splice(opportunityLookupIndex, 1);
            fs.writeFileSync(recipeFilePath, withBothLines.join('\n'));
            confirmationMock().mockResolvedValue(RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_SAVE_LABEL);
            await openRenderedCockpit();
            expect(findObject(loadModel(), 'Account').selfReference.friendChoices).toEqual([{ ...CONTACT, isOnCopy: true }]);

            await receivedMessageHandler({ ...SAVE_BOTH_MESSAGE, friends: [CONTACT] });

            expect(showInformationMessageSpy).not.toHaveBeenCalledWith(expect.stringContaining('already carries exactly those friends'));
            const [, editOptions] = confirmationMock().mock.calls[0];
            expect(editOptions.detail).toContain('Friends removed');
            expect(editOptions.detail).toContain('Opportunity (Opportunity_NickName)');
            expect(readRecipe()).not.toContain('Opportunity_child_NickName');
            expect(readRecipe()).toContain('nickname: Contact_child_NickName');
            expect(showInformationMessageSpy).toHaveBeenCalledWith(expect.stringContaining('removed Opportunity_child_NickName'));

        });

        // A snowfakery COPY IS TOLD BY ITS NAME, SO ONLY A NESTED COPY CAN CARRY A NICKNAME THAT IS NOT AN API NAME
        if ( layout === 'nested' ) {

            it('escapes a copy\'s nickname in the notification, so a link written into the recipe is never one a click runs', async () => {

                const commandLinkNickname = '[x](command:workbench.action.terminal.new)';
                fs.writeFileSync(recipeFilePath, setUpText([CONTACT]).replace(`nickname: ${COPY_NICKNAME}`, `nickname: ${commandLinkNickname}`));
                confirmationMock().mockResolvedValue(RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_REMOVE_LABEL);
                await openRenderedCockpit();

                await receivedMessageHandler(REMOVE_MESSAGE);

                expect(readRecipe()).not.toContain(commandLinkNickname);
                const [removedNotification] = showInformationMessageSpy.mock.calls[0];
                expect(removedNotification).toContain(`Removed the self-reference ${RecipeYamlScalar.escapeForNotification(commandLinkNickname)}`);
                expect(removedNotification).not.toContain('](command:');

            });

        }

        it.each([
            ['the copy was written by hand since the card was drawn', () => fs.writeFileSync(recipeFilePath, setUpText([])), `the recipe already holds the self-reference ${COPY_NICKNAME}`],
            ['the self-lookup is gone from the run\'s metadata', () => fs.writeFileSync(objectsWrapperFilePath, JSON.stringify(buildObjectsWrapper({}))), 'Account has no lookup to itself in this run\'s metadata'],
            ['a ticked friend is gone from the recipe', () => fs.writeFileSync(recipeFilePath, recipeText.replace('Opportunity_NickName', 'Opportunity_Renamed')), 'the Opportunity block Opportunity_NickName is no longer a friend the recipe holds with a lookup to Account'],
            ['the recipe file is gone', () => fs.rmSync(recipeFilePath), 'the recipe file no longer exists in this workspace'],
            ['the run\'s objects wrapper is gone', () => fs.rmSync(objectsWrapperFilePath), 'the run\'s objects wrapper no longer exists in this workspace']
        ])('refuses before asking when %s, and writes nothing', async (_description, changeWorkspace, expectedReason) => {

            await openRenderedCockpit();
            changeWorkspace();
            const recipeBeforeTheSave = fs.existsSync(recipeFilePath) ? readRecipe() : undefined;

            await receivedMessageHandler(SAVE_BOTH_MESSAGE);

            expect(confirmationMock()).not.toHaveBeenCalled();
            expect(showWarningMessageSpy).toHaveBeenCalledTimes(1);
            expect(showWarningMessageSpy.mock.calls[0][0]).toContain('The self-reference of Account (Account_NickName) was not set up');
            expect(showWarningMessageSpy.mock.calls[0][0]).toContain(expectedReason);
            expect(fs.existsSync(recipeFilePath) ? readRecipe() : undefined).toBe(recipeBeforeTheSave);
            expect(showInformationMessageSpy).not.toHaveBeenCalled();
            expect(postedPanelMessages.filter(hostMessage => hostMessage.command === 'wireLookupState').map(hostMessage => hostMessage.isRunning)).toEqual([true, false]);

        });

        it('plans again after the answer: a recipe changed while the confirmation was open is refused, not written over', async () => {

            const changedWhileAsking = setUpText([]);
            confirmationMock().mockImplementation(() => {
                fs.writeFileSync(recipeFilePath, changedWhileAsking);
                return RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_SAVE_LABEL;
            });
            await openRenderedCockpit();

            await receivedMessageHandler(SAVE_BOTH_MESSAGE);

            expect(readRecipe()).toBe(changedWhileAsking);
            expect(showWarningMessageSpy.mock.calls[0][0]).toContain(`the recipe already holds the self-reference ${COPY_NICKNAME}`);
            expect(showInformationMessageSpy).not.toHaveBeenCalled();

        });

        it('a remove is refused, and nothing written, once the copy is gone or the self-lookup is', async () => {

            const withContactText = setUpText([CONTACT]);
            fs.writeFileSync(recipeFilePath, withContactText);
            confirmationMock().mockResolvedValue(RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_REMOVE_LABEL);
            await openRenderedCockpit();

            fs.writeFileSync(objectsWrapperFilePath, JSON.stringify(buildObjectsWrapper({})));
            await receivedMessageHandler(REMOVE_MESSAGE);
            expect(readRecipe()).toBe(withContactText);
            expect(showWarningMessageSpy.mock.calls[0][0]).toContain('The self-reference of Account (Account_NickName) was not removed');
            expect(showWarningMessageSpy.mock.calls[0][0]).toContain('Account has no lookup to itself in this run\'s metadata');

            fs.writeFileSync(objectsWrapperFilePath, JSON.stringify(buildObjectsWrapper()));
            fs.writeFileSync(recipeFilePath, recipeText);
            await receivedMessageHandler(REMOVE_MESSAGE);
            expect(readRecipe()).toBe(recipeText);
            expect(showWarningMessageSpy.mock.calls[1][0]).toContain('the recipe no longer holds one');
            expect(confirmationMock()).not.toHaveBeenCalled();

        });

        it('an edit is refused once the copy is gone, and a save once the object\'s block has no self-lookup line to point at it', async () => {

            fs.writeFileSync(recipeFilePath, setUpText([CONTACT]));
            await openRenderedCockpit();

            fs.writeFileSync(recipeFilePath, recipeText);
            await receivedMessageHandler(SAVE_BOTH_MESSAGE);

            expect(readRecipe()).toBe(recipeText);
            expect(showWarningMessageSpy.mock.calls[0][0]).toContain('The self-reference of Account (Account_NickName) was not changed');
            expect(showWarningMessageSpy.mock.calls[0][0]).toContain('the recipe no longer holds a self-reference to change');

            const withoutSelfLookupLine = recipeText.split('\n').filter(recipeLine => !recipeLine.includes('ParentId:')).join('\n');
            fs.writeFileSync(recipeFilePath, withoutSelfLookupLine);
            confirmationMock().mockResolvedValue(RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_SAVE_LABEL);
            await openRenderedCockpit();
            await receivedMessageHandler({ command: 'saveSelfReference', ...ACCOUNT_NAMES, friends: [] });

            expect(readRecipe()).toBe(withoutSelfLookupLine);
            expect(showWarningMessageSpy.mock.calls[1][0]).toContain('has no one-line ParentId field');
            expect(showInformationMessageSpy).not.toHaveBeenCalled();

        });

        it('a remove is refused by the writer while a block the person wrote still points at the copy, and when the copy went while the confirmation was open', async () => {

            const withContactText = setUpText([]);
            const pointedAtCopy = layout === 'nested'
                ? withContactText.replace('        AccountId: Account_NickName\n    # Opportunity', `        AccountId: ${COPY_NICKNAME}\n    # Opportunity`)
                : withContactText.replace(`    LastName: \${{fake.last_name}}\n    AccountId: ${TODO}`, `    LastName: \${{fake.last_name}}\n    AccountId: ${COPY_NICKNAME}`);
            expect(pointedAtCopy).not.toBe(withContactText);
            fs.writeFileSync(recipeFilePath, pointedAtCopy);
            confirmationMock().mockResolvedValue(RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_REMOVE_LABEL);
            await openRenderedCockpit();

            await receivedMessageHandler(REMOVE_MESSAGE);

            expect(readRecipe()).toBe(pointedAtCopy);
            expect(showWarningMessageSpy.mock.calls[0][0]).toContain(`points at ${COPY_NICKNAME}`);

            confirmationMock().mockImplementation(() => {
                fs.writeFileSync(recipeFilePath, recipeText);
                return RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_REMOVE_LABEL;
            });
            await receivedMessageHandler(REMOVE_MESSAGE);

            expect(readRecipe()).toBe(recipeText);
            expect(showWarningMessageSpy.mock.calls[1][0]).toContain('the recipe no longer holds one');
            expect(showInformationMessageSpy).not.toHaveBeenCalled();

        });

        it('refuses when a ticked friend\'s nickname is no longer unique in the recipe', async () => {

            await openRenderedCockpit();
            const secondContactLines = layout === 'nested'
                ? ['    - object: Contact', '      nickname: Contact_NickName', '      count: 1', '      fields:', '        LastName: Twin', '        AccountId: Account_NickName']
                : ['', '- object: Contact', '  nickname: Contact_NickName', '  count: 1', '  fields:', '    LastName: Twin', `    AccountId: ${TODO}`];
            const withTwin = layout === 'nested'
                ? recipeText.replace('    # Opportunity (Parents: Account)\n', `${secondContactLines.join('\n')}\n    # Opportunity (Parents: Account)\n`)
                : `${recipeText.replace(/\n$/, '')}\n${secondContactLines.join('\n')}\n`;
            expect(withTwin).not.toBe(recipeText);
            fs.writeFileSync(recipeFilePath, withTwin);
            confirmationMock().mockResolvedValue(RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_SAVE_LABEL);

            await receivedMessageHandler(SAVE_BOTH_MESSAGE);

            expect(readRecipe()).toBe(withTwin);
            expect(showWarningMessageSpy).toHaveBeenCalledTimes(1);
            expect(showWarningMessageSpy.mock.calls[0][0]).toContain('The self-reference of Account (Account_NickName) was not set up');
            expect(showInformationMessageSpy).not.toHaveBeenCalled();

        });

        it('refuses when the run\'s objects wrapper is not JSON', async () => {

            await openRenderedCockpit();
            fs.writeFileSync(objectsWrapperFilePath, '{ not json');

            await receivedMessageHandler(SAVE_BOTH_MESSAGE);

            expect(readRecipe()).toBe(recipeText);
            expect(showWarningMessageSpy.mock.calls[0][0]).toContain('the recipe file or the run\'s objects wrapper could not be read');

        });

        it('a remove cancelled at the confirmation leaves the file as it is', async () => {

            const withContactText = setUpText([CONTACT]);
            fs.writeFileSync(recipeFilePath, withContactText);
            confirmationMock().mockResolvedValue(undefined);
            await openRenderedCockpit();

            await receivedMessageHandler(REMOVE_MESSAGE);

            expect(readRecipe()).toBe(withContactText);
            expect(showInformationMessageSpy).not.toHaveBeenCalled();

        });

    });

});
