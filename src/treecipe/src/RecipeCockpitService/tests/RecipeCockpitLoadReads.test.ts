import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: () => ({ get: () => undefined, update: async () => undefined, inspect: () => undefined }) },
    window: {}
}), { virtual: true });

import { ConfigurationService } from '../../ConfigurationService/ConfigurationService';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { IRecipeCockpitLoadedRecipe } from '../RecipeCockpitViewModel';

/*
    What a cockpit load reads from disk a second time (#802). The objects wrapper, validation rule
    files and page layouts are kept between loads while their files are unchanged, so the reload a
    "Save as new Treecipe" ends in reads only the custom recipe it wrote. A file edited by hand is read
    again, and a custom folder deleted by hand leaves no card behind.

    validationRuleWorkspace's faker-js run, with Gadget__c's Score_High rule file and a Gadget__c page
    layout that requires Code__c added to a copy of it.
*/
const FIXTURE_PATH = path.join(__dirname, 'mocks', 'validationRuleWorkspace');
const RUN_FOLDER_NAME = 'recipe-fakerjs-2026-10-01T09-00-00';
const TREE_FOLDER_NAME = 'Gadget__c-thru-Widget__c';
const CUSTOM_TREE_FOLDER_NAME = `custom-${TREE_FOLDER_NAME}`;
const OBJECTS_RELATIVE_PATH = 'force-app/main/default/objects';

const scoreHighRuleXml = (fullName: string) => `<?xml version="1.0" encoding="UTF-8"?>
<ValidationRule xmlns="http://soap.sforce.com/2006/04/metadata">
    <fullName>${fullName}</fullName>
    <active>true</active>
    <errorConditionFormula>Score__c &gt; 5</errorConditionFormula>
    <errorMessage>Score is too high.</errorMessage>
</ValidationRule>
`;

const gadgetLayoutXml = (requiredFieldApiNames: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<Layout xmlns="http://soap.sforce.com/2006/04/metadata">
    <layoutSections>
        <layoutColumns>
${requiredFieldApiNames.map(fieldApiName => `            <layoutItems>\n                <behavior>Required</behavior>\n                <field>${fieldApiName}</field>\n            </layoutItems>`).join('\n')}
        </layoutColumns>
    </layoutSections>
</Layout>
`;

// A HAND EDIT COMES SECONDS AFTER THE LOAD THAT READ THE FILE; A TEST WRITES WITHIN THE SAME MILLISECOND, SO IT MOVES THE CLOCK THE WAY THE EDIT WOULD
function editLikeAPerson(filePath: string, fileText: string): void {
    fs.writeFileSync(filePath, fileText);
    const later = new Date(fs.statSync(filePath).mtimeMs + 5000);
    fs.utimesSync(filePath, later, later);
}

describe('RecipeCockpitModelBuild: what a load reads again (#802)', () => {

    let workspaceRoot: string;
    let runFolderPath: string;
    let wrapperFilePath: string;
    let ruleFilePath: string;
    let layoutFilePath: string;
    let recipeFilePath: string;

    beforeEach(() => {
        workspaceRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-load-reads-')));
        fs.cpSync(FIXTURE_PATH, workspaceRoot, { recursive: true });
        fs.writeFileSync(path.join(workspaceRoot, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }] }));
        runFolderPath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', RUN_FOLDER_NAME);
        wrapperFilePath = path.join(runFolderPath, 'treecipeObjectsWrapper-2026-10-01T09-00-00.json');
        recipeFilePath = path.join(runFolderPath, TREE_FOLDER_NAME, `recipe-fakerjs--${TREE_FOLDER_NAME}-2026-10-01T09-00-00.yml`);
        ruleFilePath = path.join(workspaceRoot, OBJECTS_RELATIVE_PATH, 'Gadget__c', 'validationRules', 'Score_High.validationRule-meta.xml');
        fs.mkdirSync(path.dirname(ruleFilePath), { recursive: true });
        fs.writeFileSync(ruleFilePath, scoreHighRuleXml('Score_High'));
        layoutFilePath = path.join(workspaceRoot, 'force-app', 'main', 'default', 'layouts', 'Gadget__c-Gadget Layout.layout-meta.xml');
        fs.mkdirSync(path.dirname(layoutFilePath), { recursive: true });
        fs.writeFileSync(layoutFilePath, gadgetLayoutXml(['Code__c']));
        jest.spyOn(ConfigurationService, 'resolveObjectsDirectoryPath').mockImplementation(root => path.join(root, OBJECTS_RELATIVE_PATH));
    });

    afterEach(() => {
        fs.rmSync(workspaceRoot, { recursive: true, force: true });
    });

    const load = (customTreeFolderName?: string): IRecipeCockpitLoadedRecipe => RecipeCockpitModelBuild.loadRecipeRunByRuns(
        RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes')),
        workspaceRoot,
        RUN_FOLDER_NAME,
        customTreeFolderName ? new Map([[RUN_FOLDER_NAME, customTreeFolderName]]) : new Map()
    );

    const fieldOf = (loadedRecipe: IRecipeCockpitLoadedRecipe, objectApiName: string, fieldApiName: string) => loadedRecipe.recipeViewModel.objects
        .find(objectViewModel => objectViewModel.objectApiName === objectApiName)?.fields
        .find(fieldViewModel => fieldViewModel.fieldApiName === fieldApiName);

    // EVERY FILE OPENED OR READ, BY PATH: readFileSync BY PATH OR BY DESCRIPTOR, AND openSync, WHICH THE LAYOUT AND RULE READERS OPEN THROUGH
    function recordFileReads(): string[] {
        const readFilePaths: string[] = [];
        const realOpenSync = fs.openSync;
        jest.spyOn(fs, 'openSync').mockImplementation((...openArguments: Parameters<typeof fs.openSync>) => {
            readFilePaths.push(String(openArguments[0]));
            return realOpenSync(...openArguments);
        });
        const realReadFileSync = fs.readFileSync;
        jest.spyOn(fs, 'readFileSync').mockImplementation(((...readArguments: Parameters<typeof fs.readFileSync>) => {
            if ( typeof readArguments[0] === 'string' ) {
                readFilePaths.push(readArguments[0]);
            }
            return realReadFileSync(...readArguments);
        }) as typeof fs.readFileSync);
        return readFilePaths;
    }

    test('the fixture reaches every file the cache keeps: the wrapper, the rule\'s file and the layout', () => {
        const readFilePaths = recordFileReads();
        const loadedRecipe = load();
        expect(readFilePaths).toEqual(expect.arrayContaining([wrapperFilePath, ruleFilePath, layoutFilePath]));
        expect(fieldOf(loadedRecipe, 'Gadget__c', 'Score__c')?.validationRules?.sourceRuleNames).toEqual(['Score_High']);
        expect(fieldOf(loadedRecipe, 'Gadget__c', 'Code__c')?.requiredByLayoutNames).toEqual(['Gadget Layout']);
    });

    test('a second load reads the recipe again but not the wrapper, the rule file or the layout, and draws the same model', () => {
        const firstLoad = load();
        const readFilePaths = recordFileReads();
        const secondLoad = load();
        expect(readFilePaths).not.toContain(wrapperFilePath);
        expect(readFilePaths).not.toContain(ruleFilePath);
        expect(readFilePaths).not.toContain(layoutFilePath);
        expect(readFilePaths).toContain(recipeFilePath);
        expect(secondLoad.recipeViewModel).toEqual(firstLoad.recipeViewModel);
    });

    test('a load hands out its own copy: what one load\'s model is given never reaches the next', () => {
        const firstLoad = load();
        const scoreField = fieldOf(firstLoad, 'Gadget__c', 'Score__c');
        scoreField.fieldLabel = 'changed by the first load';
        // NESTED, AND NOTHING A LOAD SETS AGAIN: ONLY A DEEP COPY KEEPS IT FROM THE NEXT LOAD
        scoreField.validationRules.notAppliedRules.push({ ruleName: 'Added_By_The_First_Load', reason: '' });
        firstLoad.recipeViewModel.objects.forEach(objectViewModel => { objectViewModel.recordCount = 99; });
        const secondLoad = load();
        expect(fieldOf(secondLoad, 'Gadget__c', 'Score__c')?.fieldLabel).not.toBe('changed by the first load');
        expect(fieldOf(secondLoad, 'Gadget__c', 'Score__c')?.validationRules?.notAppliedRules.map(notAppliedRule => notAppliedRule.ruleName)).toEqual(['Score_High', 'Score_Low']);
        expect(secondLoad.recipeViewModel.objects.some(objectViewModel => objectViewModel.recordCount === 99)).toBe(false);
    });

    test('the reload after "Save as new Treecipe" reads only the custom recipe and its definition', () => {
        load();
        const customFolderPath = path.join(runFolderPath, CUSTOM_TREE_FOLDER_NAME);
        fs.mkdirSync(customFolderPath);
        const customRecipeFilePath = path.join(customFolderPath, `recipe-fakerjs--${CUSTOM_TREE_FOLDER_NAME}.yml`);
        fs.copyFileSync(recipeFilePath, customRecipeFilePath);
        fs.writeFileSync(path.join(customFolderPath, 'customTreecipe.json'), JSON.stringify({ version: 1, sourceRunFolderName: RUN_FOLDER_NAME, sourceTreeFolderName: TREE_FOLDER_NAME }));

        const readFilePaths = recordFileReads();
        const customLoad = load(CUSTOM_TREE_FOLDER_NAME);

        expect(customLoad.recipeViewModel.selectedCustomTreeFolderName).toBe(CUSTOM_TREE_FOLDER_NAME);
        expect(customLoad.recipeViewModel.trees.map(tree => tree.folderName)).toEqual([CUSTOM_TREE_FOLDER_NAME]);
        expect(readFilePaths).not.toContain(wrapperFilePath);
        expect(readFilePaths).not.toContain(ruleFilePath);
        expect(readFilePaths).not.toContain(layoutFilePath);
        expect(readFilePaths).not.toContain(recipeFilePath);
        expect(readFilePaths).toContain(customRecipeFilePath);
    });

    test('a custom folder deleted by hand before the reload leaves no card: the run\'s own trees are drawn', () => {
        const customFolderPath = path.join(runFolderPath, CUSTOM_TREE_FOLDER_NAME);
        fs.mkdirSync(customFolderPath);
        fs.copyFileSync(recipeFilePath, path.join(customFolderPath, `recipe-fakerjs--${CUSTOM_TREE_FOLDER_NAME}.yml`));
        expect(load(CUSTOM_TREE_FOLDER_NAME).recipeViewModel.selectedCustomTreeFolderName).toBe(CUSTOM_TREE_FOLDER_NAME);

        fs.rmSync(customFolderPath, { recursive: true });
        const reload = load(CUSTOM_TREE_FOLDER_NAME);

        expect(reload.recipeViewModel.selectedCustomTreeFolderName).toBeUndefined();
        expect(reload.recipeViewModel.runs.some(run => run.customTreeFolderName === CUSTOM_TREE_FOLDER_NAME)).toBe(false);
        expect(reload.recipeViewModel.trees.map(tree => tree.folderName)).toEqual([TREE_FOLDER_NAME]);
    });

    test('a validation rule edited by hand is read again on the next load', () => {
        expect(fieldOf(load(), 'Gadget__c', 'Score__c')?.validationRules?.sourceRuleNames).toEqual(['Score_High']);
        editLikeAPerson(ruleFilePath, scoreHighRuleXml('Some_Other_Rule'));
        expect(fieldOf(load(), 'Gadget__c', 'Score__c')?.validationRules?.sourceRuleNames).toBeUndefined();
    });

    test('a layout edited by hand is read again on the next load', () => {
        expect(fieldOf(load(), 'Gadget__c', 'Notes__c')?.requiredByLayoutNames).toBeUndefined();
        editLikeAPerson(layoutFilePath, gadgetLayoutXml(['Code__c', 'Notes__c']));
        expect(fieldOf(load(), 'Gadget__c', 'Notes__c')?.requiredByLayoutNames).toEqual(['Gadget Layout']);
    });

    test('a regenerated objects wrapper is read again on the next load', () => {
        expect(fieldOf(load(), 'Gadget__c', 'Score__c')?.fieldLabel).not.toBe('Score, regenerated');
        const wrapper = JSON.parse(fs.readFileSync(wrapperFilePath, 'utf8'));
        wrapper.ObjectToObjectInfoMap.Gadget__c.Fields.find((field: { fieldName: string }) => field.fieldName === 'Score__c').fieldLabel = 'Score, regenerated';
        editLikeAPerson(wrapperFilePath, JSON.stringify(wrapper));
        expect(fieldOf(load(), 'Gadget__c', 'Score__c')?.fieldLabel).toBe('Score, regenerated');
    });

    test('a recipe edited to the same size, with the timestamps left as they were, still shows its new content', () => {
        const recipeText = fs.readFileSync(recipeFilePath, 'utf8');
        const firstLoad = load();
        const recordCountLine = /^(\s+count: )(\d)$/m.exec(recipeText);
        expect(recordCountLine).not.toBeNull();
        const editedCount = recordCountLine[2] === '7' ? '8' : '7';
        const originalStats = fs.statSync(recipeFilePath);
        fs.writeFileSync(recipeFilePath, recipeText.replace(recordCountLine[0], `${recordCountLine[1]}${editedCount}`));
        fs.utimesSync(recipeFilePath, originalStats.atime, originalStats.mtime);
        const objectWithCount = firstLoad.recipeViewModel.objects.find(objectViewModel => objectViewModel.recordCount === Number(recordCountLine[2]));
        expect(load().recipeViewModel.objects.find(objectViewModel => objectViewModel.objectApiName === objectWithCount?.objectApiName)?.recordCount).toBe(Number(editedCount));
    });

});
