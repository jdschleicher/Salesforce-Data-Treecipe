import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('vscode', () => ({
    window: { createWebviewPanel: jest.fn(), withProgress: jest.fn(), showWarningMessage: jest.fn(), showQuickPick: jest.fn() },
    commands: { executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    ProgressLocation: { Notification: 15 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RecipeCockpitTreeSelectionStore } from '../RecipeCockpitTreeSelectionStore';
import { IRecipeCockpitObjectViewModel, IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';

/*
    #745: a field row's requiredBy. The objects wrapper records "field" (its own XML made it
    required); a standard field Salesforce requires is "standard", whether the row comes from the
    wrapper or only from the recipe file (Account.Name); "field" wins; every other row has no key.
*/

const RUN_FOLDER_NAME = 'recipe-2026-12-01T00-00-00';
const TREE_KEY = 'RelationshipTree_1';

const ACCOUNT_RECIPE = [
    '- object: Account',
    '  nickname: Account_NickName',
    '  count: 1',
    '  fields:',
    '    Name: ${{ faker.company.name() }}',
    '    Site: ${{ faker.lorem.word() }}',
    '    Rating: ${{ faker.lorem.word() }}',
    '    Layout_Claim__c: ${{ faker.lorem.word() }}',
    '    Numeric_Claim__c: ${{ faker.lorem.word() }}',
    '    Contract_Code__c: ${{ faker.lorem.word() }}',
    '- object: Opportunity',
    '  nickname: Opportunity_NickName',
    '  count: 1',
    '  fields:',
    '    StageName: Prospecting',
    '    CloseDate: ${{ faker.date.soon() }}',
    ''
].join('\n');

describe('RecipeCockpitModelBuild, a required field (#745)', () => {

    let workspaceRoot: string;

    beforeEach(() => {

        workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-cockpit-required-'));
        const runFolderPath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', RUN_FOLDER_NAME);
        fs.mkdirSync(path.join(runFolderPath, TREE_KEY), { recursive: true });

        const wrapperField = (fieldName: string, extra: Record<string, unknown> = {}, objectName = 'Account') => ({ objectName, fieldName, fieldLabel: fieldName, type: 'Text', recipeValue: '${{ faker.lorem.word() }}', ...extra });
        fs.writeFileSync(path.join(runFolderPath, 'treecipeObjectsWrapper-2026-12-01T00-00-00.json'), JSON.stringify({
            ObjectToObjectInfoMap: {
                Account: {
                    Fields: [
                        wrapperField('Site', { requiredBy: 'field' }),
                        wrapperField('Rating'),
                        wrapperField('Layout_Claim__c', { requiredBy: 'layout' }),
                        wrapperField('Numeric_Claim__c', { requiredBy: 1 }),
                        wrapperField('Contract_Code__c', { requiredBy: 'standard' })
                    ],
                    RelationshipDetail: { level: 0, parentObjectToFieldReferences: {} }
                },
                Opportunity: {
                    Fields: [
                        wrapperField('StageName', { requiredBy: 'field' }, 'Opportunity'),
                        wrapperField('CloseDate', {}, 'Opportunity')
                    ],
                    RelationshipDetail: { level: 0, parentObjectToFieldReferences: {} }
                }
            },
            RecipeFiles: [{ objects: ['Account', 'Opportunity'] }]
        }));
        fs.writeFileSync(path.join(runFolderPath, TREE_KEY, `recipe--${TREE_KEY}-2026-12-01T00-00-00.yml`), ACCOUNT_RECIPE);

    });

    afterEach(() => {
        fs.rmSync(workspaceRoot, { recursive: true, force: true });
    });

    const accountFields = (recipeViewModel: IRecipeCockpitRecipeViewModel) =>
        recipeViewModel.objects.find(objectViewModel => objectViewModel.objectApiName === 'Account').fields;

    const accountField = (recipeViewModel: IRecipeCockpitRecipeViewModel, fieldApiName: string) =>
        accountFields(recipeViewModel).find(fieldViewModel => fieldViewModel.fieldApiName === fieldApiName);

    test('a field the wrapper records as required by its XML is required by "field"', () => {

        expect(accountField(RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot), 'Site').requiredBy).toBe('field');

    });

    test('Account.Name, a row only the recipe file carries, is required by "standard"', () => {

        const nameField = accountField(RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot), 'Name');

        expect(nameField.isOnlyInRecipeFile).toBe(true);
        expect(nameField.requiredBy).toBe('standard');

    });

    test.each(['Rating', 'Layout_Claim__c', 'Numeric_Claim__c', 'Contract_Code__c'])('%s, not required or with a requiredBy the wrapper cannot claim, has no requiredBy key', fieldApiName => {

        expect(accountField(RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot), fieldApiName)).not.toHaveProperty('requiredBy');

    });

    test.each([
        ['StageName', 'field'],
        ['CloseDate', 'standard']
    ])('Opportunity.%s, a wrapper row on the standard list, is required by "%s": a recorded "field" wins', (fieldApiName, expectedRequiredBy) => {

        const opportunityFields = RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot).objects.find(objectViewModel => objectViewModel.objectApiName === 'Opportunity').fields;
        const fieldViewModel = opportunityFields.find(candidate => candidate.fieldApiName === fieldApiName);

        expect(fieldViewModel.isOnlyInRecipeFile).toBe(false);
        expect(fieldViewModel.requiredBy).toBe(expectedRequiredBy);

    });

    // #746: THE PROJECT'S PAGE LAYOUTS, READ WHEN THE MODEL IS BUILT
    describe('a field a page layout makes required (#746)', () => {

        const writeLayouts = (layoutXmlByFileName: Record<string, string>) => {
            const layoutsDirectoryPath = path.join(workspaceRoot, 'force-app', 'main', 'default', 'layouts');
            fs.mkdirSync(layoutsDirectoryPath, { recursive: true });
            fs.writeFileSync(path.join(workspaceRoot, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }] }));
            Object.entries(layoutXmlByFileName).forEach(([fileName, layoutXml]) => fs.writeFileSync(path.join(layoutsDirectoryPath, fileName), layoutXml));
        };
        const layoutRequiring = (...fieldApiNames: string[]) => '<Layout xmlns="http://soap.sforce.com/2006/04/metadata"><layoutSections><layoutColumns>'
            + fieldApiNames.map(fieldApiName => `<layoutItems><behavior>Required</behavior><field>${fieldApiName}</field></layoutItems>`).join('')
            + '</layoutColumns></layoutSections></Layout>';

        beforeEach(() => writeLayouts({
            'Account-Partner Account Layout.layout-meta.xml': layoutRequiring('Rating', 'Site', 'Name', 'Ghost__c'),
            'Account-Account Layout.layout-meta.xml': layoutRequiring('Rating'),
            'Account-Broken Layout.layout-meta.xml': '<Layout><layoutSections>'
        }));

        test('a field only a layout requires is required by "layout", naming every layout that does, sorted', () => {

            const ratingField = accountField(RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot), 'Rating');

            expect(ratingField.requiredBy).toBe('layout');
            expect(ratingField.requiredByLayoutNames).toEqual(['Account Layout', 'Partner Account Layout']);

        });

        test.each([
            ['Site', 'field'],
            ['Name', 'standard']
        ])('%s keeps "%s", and carries the layout names beside it', (fieldApiName, expectedRequiredBy) => {

            const fieldViewModel = accountField(RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot), fieldApiName);

            expect(fieldViewModel.requiredBy).toBe(expectedRequiredBy);
            expect(fieldViewModel.requiredByLayoutNames).toEqual(['Partner Account Layout']);

        });

        test('a layout naming a field the object does not have adds no row, and a field no layout requires has no names', () => {

            const recipeViewModel = RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot);

            expect(accountField(recipeViewModel, 'Ghost__c')).toBeUndefined();
            expect(accountField(recipeViewModel, 'Contract_Code__c')).not.toHaveProperty('requiredByLayoutNames');
            expect(accountField(recipeViewModel, 'Contract_Code__c')).not.toHaveProperty('requiredBy');

        });

        test('a project with no layouts folder builds exactly the model it built before layouts were read', () => {

            const withLayouts = RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot);
            fs.rmSync(path.join(workspaceRoot, 'force-app'), { recursive: true, force: true });
            const withoutLayouts = RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot);

            expect(JSON.stringify(withoutLayouts)).not.toContain('requiredByLayoutNames');
            expect(accountField(withoutLayouts, 'Rating')).not.toHaveProperty('requiredBy');
            expect(accountField(withLayouts, 'Rating').requiredBy).toBe('layout');

        });

    });

    test('an iteration-only row of a standard required field is required by "standard"; any other has no key', () => {

        const objectViewModel = { objectApiName: 'Account', fields: [] } as unknown as IRecipeCockpitObjectViewModel;
        const iterationObject = RecipeCockpitTreeSelectionStore.buildIterationObjectViewModel(objectViewModel, {
            nickname: 'Account_NickName_2',
            lineNumber: 1,
            fields: [
                { fieldApiName: 'Name', recipeValue: 'Acme', lineNumber: 2 },
                { fieldApiName: 'Rating', recipeValue: 'Hot', lineNumber: 3 }
            ]
        } as any);

        expect(iterationObject.fields.find(fieldViewModel => fieldViewModel.fieldApiName === 'Name').requiredBy).toBe('standard');
        expect(iterationObject.fields.find(fieldViewModel => fieldViewModel.fieldApiName === 'Rating')).not.toHaveProperty('requiredBy');

    });

});
