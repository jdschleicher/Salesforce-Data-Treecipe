import * as path from 'path';

import { RECIPE_COCKPIT_UPDATER_TAB_LABEL } from '../RecipeCockpitShellConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';
import { runPanelScript } from './RecipeCockpitPanelHarness';

// THE ACCOUNT TREE'S Contact, LOADED UNDER ONE Account, WITH ITS Generate new records VIEW OPEN: WHAT THE #748 AND #831 SUITES BOTH START FROM

const TREE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');
export const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const NO_EDITS = { columnEdits: [], markedRowIndexes: [], changedCells: [], cutCells: [], editSummary: { markedRecordCount: 0, updatableRecordCount: 0, changedFieldApiNames: [], hasUnmarkedChanges: false } };

// Contact HOLDS LastName (STANDARD, REQUIRED, A RECIPE LINE) AND THE LOCKED AccountId; A CUSTOM Email__c A RULE NAMES IS ADDED AS THE HOST WOULD POST IT
const loadTreeRecipe = (adjustTree?: (tree: any, recipeViewModel: IRecipeCockpitRecipeViewModel) => void): IRecipeCockpitRecipeViewModel => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    const recipeViewModel = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, 'recipe-2026-09-20T10-00-00').recipeViewModel;
    const contactObject = recipeViewModel.objects.find(objectViewModel => objectViewModel.objectApiName === 'Contact');
    contactObject.fields.push({
        fieldApiName: 'Email__c', fieldLabel: 'Email', fieldType: 'Email', fieldTypeWithSize: 'Email', recipeValue: '${{fake.Email}}', controllingField: '', isOnlyInRecipeFile: false,
        validationRules: { appliedRuleNames: ['Email_Format'], notAppliedRules: [], sourceRuleNames: [] }
    } as any);
    if (adjustTree) { adjustTree(recipeViewModel.trees.find(tree => tree.treeKey === ACCOUNT_TREE_KEY), recipeViewModel); }
    return recipeViewModel;
};

export const openGenerateNewRecords = (adjustTree?: (tree: any, recipeViewModel: IRecipeCockpitRecipeViewModel) => void) => {
    const panel = runPanelScript();
    panel.postToPanel({ command: 'recipeData', recipe: loadTreeRecipe(adjustTree), renderSequence: 1 });
    panel.postToPanel({ command: 'rendered' });
    panel.expandAllTrees();
    const accountCard = panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeObjectName').some((nameElement: any) => nameElement.textContent.includes('OtherChildObject__c')));
    panel.openAdapterStructure(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);
    const updaterPanel = panel.findAll(accountCard, 'treeUpdater')[0];
    const contactObject = panel.findAll(updaterPanel, 'updaterObject').find((objectElement: any) => panel.findAll(objectElement, 'updaterObjectName')[0].textContent === 'Contact');
    panel.findAll(contactObject.children[0], 'updaterObjectNewRecords')[0].dispatch('click');
    panel.postToPanel({
        command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa',
        objects: [
            { objectApiName: 'Account', totalSize: 1, recordCount: 1, isTruncated: false, hiddenColumnCount: 0, columns: ['Id'], rows: [['001A']], ...NO_EDITS },
            { objectApiName: 'Contact', totalSize: 0, recordCount: 0, isTruncated: false, hiddenColumnCount: 0, columns: ['Id'], rows: [], ...NO_EDITS,
                newRecordsParents: [{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 1, isParentRead: true }] }
        ]
    });
    const newPanel = panel.findAll(contactObject, 'updaterObjectView-new')[0];
    const rowNamed = (fieldApiName: string) => panel.findAll(newPanel, 'updaterNewRecordsField').find((rowElement: any) => panel.findAll(rowElement, 'updaterFieldName')[0].textContent === fieldApiName);
    const control = (className: string) => panel.findAll(newPanel, className)[0];
    const shownFields = () => panel.findAll(newPanel, 'updaterNewRecordsField').filter((rowElement: any) => !panel.isHidden(rowElement)).map((rowElement: any) => panel.findAll(rowElement, 'updaterFieldName')[0].textContent);
    const isChosen = (fieldApiName: string) => panel.findAll(rowNamed(fieldApiName), 'updaterFieldChoose')[0].attributes['aria-checked'] === 'true';
    const generatedFields = () => {
        panel.findAll(newPanel, 'updaterNewRecordsGenerate')[0].dispatch('click');
        const generateMessages = panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'generateUpdaterNewRecords');
        return generateMessages[generateMessages.length - 1].fields.map((field: any) => field.fieldApiName);
    };
    return { panel, updaterPanel, contactObject, newPanel, rowNamed, control, shownFields, isChosen, generatedFields };
};
