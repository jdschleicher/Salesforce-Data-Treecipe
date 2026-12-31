import * as path from 'path';

jest.mock('vscode', () => ({}), { virtual: true });
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';
import { IRecipeCockpitDatasetJourneyMessage } from '../RecipeCockpitDatasetsHost';
import { IRecipeCockpitTroubleshootingHistoryMessage } from '../RecipeCockpitTroubleshootingHost';
import { runPanelScript } from './RecipeCockpitPanelHarness';
import { RecipeCockpitShell } from '../RecipeCockpitShell';

/*
    #558: the cockpit's row presentation standard. A column table is built ONLY by buildRowTable and
    styled ONLY by sdtRowTable, and a Previously Used Data Sets row is a two-line sdtRowHeader: what a
    reader decides on first (☆, ✎, name, status, actions), then when and how it was made, led by
    the ▸. These tests fail on a table made any other way, a table rule that draws its own cell
    borders, and a data set row that goes back to one line.
*/
const HISTORY_FIXTURE_ROOT = path.join(__dirname, 'mocks', 'historyWorkspace');
const CURRENT_RUN_FOLDER_NAME = 'recipe-2026-09-20T10-00-00';
const LEAD_TREE_KEY = 'Lead-ONLY';
const DATASETS_TAB_LABEL = 'Previously Used Data Sets';

type Panel = ReturnType<typeof runPanelScript>;

const shellHtml = () => RecipeCockpitShell.buildWebviewShellHtml('testNonce');
const styleSheetOf = (html: string) => html.substring(html.indexOf('<style nonce="testNonce">'), html.indexOf('</style>'));
const panelScriptOf = (html: string) => html.substring(html.lastIndexOf('<script nonce="testNonce">'), html.lastIndexOf('</script>'));

// THE FUNCTION'S TEXT UP TO THE BRACE THAT CLOSES ITS BODY, WHETHER IT IS IN THE TEMPLATE-LITERAL SCRIPT OR esbuild'S BUNDLE (#638)
const functionBodyOf = (scriptText: string, functionName: string) => {
    const start = scriptText.indexOf(`function ${functionName}(`);
    const bodyStart = scriptText.indexOf('{', scriptText.indexOf(')', start));
    let depth = 0;
    for ( let index = bodyStart; index < scriptText.length; index++ ) {
        if ( scriptText[index] === '{' ) { depth++; }
        if ( scriptText[index] === '}' && --depth === 0 ) { return scriptText.substring(start, index + 1); }
    }
    return scriptText.substring(start);
};

const loadRecipe = (): IRecipeCockpitRecipeViewModel => RecipeCockpitModelBuild.loadRecipeRunByRuns(
    RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(HISTORY_FIXTURE_ROOT, 'treecipe', 'GeneratedRecipes')),
    HISTORY_FIXTURE_ROOT,
    CURRENT_RUN_FOLDER_NAME
).recipeViewModel;

const journeyMessage = (datasetFolderName: string): IRecipeCockpitDatasetJourneyMessage => ({
    command: 'datasetJourney',
    renderSequence: 3,
    datasetFolderName: datasetFolderName,
    journeySequence: 1,
    attemptCount: 1,
    entries: [{ kind: 'insert', kindLabel: 'Insert', status: 'succeeded', timeLabel: '2026-10-26 10:20:00', summaryText: '4 records saved', files: [] }],
    hiddenEntryCount: 0,
    otherOrgStepCount: 0,
    untrackedStepCount: 0
});

const historyMessage = (treeKey: string): IRecipeCockpitTroubleshootingHistoryMessage => ({
    command: 'troubleshootingHistory',
    renderSequence: 3,
    treeKey: treeKey,
    historySequence: 1,
    rows: [{ step: 'field-deploy', stepLabel: 'Deploy fields & dependencies', status: 'succeeded', timeMs: 1, timeLabel: '2026-10-28 10:00:00', runFolderName: CURRENT_RUN_FOLDER_NAME, files: [] }],
    hiddenRowCount: 0
});

const drawLeadDatasets = (): { panel: Panel; rows: any[] } => {
    const panel = runPanelScript({});
    const recipe = loadRecipe();
    recipe.trees.find(tree => tree.treeKey === LEAD_TREE_KEY)!.history!.datasets[0].lastInsert = { status: 'succeeded', attemptedAtLabel: '2026-10-26 10:20:00 UTC' };
    panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 3 });
    panel.postToPanel({ command: 'rendered' });
    const leadCard = panel.treeCards()[1];
    panel.chooseTreeCard(leadCard);
    panel.openTab(leadCard, DATASETS_TAB_LABEL);
    return { panel, rows: panel.findAll(panel.tabPanelOf(leadCard, 'treeDatasets'), 'treeDataset') };
};

describe('RecipeCockpitService, row presentation (#558)', () => {

    describe('the column table', () => {

        it('is made only by buildRowTable: the panel script creates a table, a thead and a th nowhere else', () => {

            const scriptText = panelScriptOf(shellHtml());
            const builderBody = functionBodyOf(scriptText, 'buildRowTable');

            ['table', 'thead', 'th'].forEach(tagName => {
                const pattern = new RegExp(`createElement\\(['"]${tagName}['"]`, 'g');
                expect({ tagName, count: (scriptText.match(pattern) || []).length }).toEqual({ tagName, count: 1 });
                expect({ tagName, count: (builderBody.match(pattern) || []).length }).toEqual({ tagName, count: 1 });
            });

        });

        it('draws its cell borders, padding and alignment from the sdtRowTable rules alone', () => {

            const ruleSelectors = styleSheetOf(shellHtml())
                .split('}')
                .map(ruleText => ruleText.split('{'))
                .filter(ruleParts => ruleParts.length === 2 && /\bborder\s*:/.test(ruleParts[1]))
                .map(ruleParts => ruleParts[0].trim())
                .filter(selector => /(^|[\s,>])(th|td)\b/.test(selector));

            expect(ruleSelectors).toEqual(['.sdtRowTable th, .sdtRowTable td']);

        });

        it('carries sdtRowTable on the History sub-tab\'s table and on a data set\'s insert journey', () => {

            const { panel, rows } = drawLeadDatasets();
            panel.findAll(rows[0], 'treeDatasetJourneyToggle')[0].dispatch('click');
            panel.postToPanel(journeyMessage(panel.findAll(rows[0], 'treeDatasetFolder')[0].textContent));

            const accountCard = panel.treeCards()[0];
            panel.chooseTreeCard(accountCard);
            panel.openTab(accountCard, 'Troubleshooting');
            panel.findAll(accountCard, 'troubleshootingSubTab').find((tabElement: any) => tabElement.textContent === 'History').dispatch('click');
            panel.postToPanel(historyMessage(loadRecipe().trees[0].treeKey));

            const journeyTables = panel.findAll(rows[0], 'sdtRowTable');
            const historyTables = panel.findAll(accountCard, 'sdtRowTable');
            expect(journeyTables.map((tableElement: any) => tableElement.className)).toEqual(['sdtRowTable treeDatasetJourneyTable']);
            expect(historyTables.map((tableElement: any) => tableElement.className)).toEqual(['sdtRowTable historyTable']);
            [...journeyTables, ...historyTables].forEach((tableElement: any) => {
                expect(tableElement.parentNode.className.split(' ')).toContain('sdtRowTableWrap');
            });

        });

        it('scrolls a wide table inside its wrapper rather than widening the page', () => {

            expect(styleSheetOf(shellHtml())).toContain('.sdtRowTableWrap { overflow: auto; max-width: 100%;');

        });

        // A RECORD PREVIEW'S DOTTED COLUMN NAMES (Owner.Manager.Name) WRAPPED BEFORE #558, AND STILL DO: ITS RULE COMES AFTER .sdtRowTable th
        it('keeps a record preview\'s header and cells wrapping, overriding the shared no-wrap header rule', () => {

            const styleSheet = styleSheetOf(shellHtml());
            const sharedHeaderRule = styleSheet.indexOf('.sdtRowTable th { white-space: nowrap; }');
            const previewRule = styleSheet.indexOf('.treeQueryTable th, .treeQueryTable td { white-space: pre-wrap; }');

            expect(sharedHeaderRule).toBeGreaterThan(-1);
            expect(previewRule).toBeGreaterThan(sharedHeaderRule);

        });

    });

    describe('the "Customize and create new recipe" modal (#677)', () => {

        const openCustomizeModal = (): Panel => {
            const panel = runPanelScript({});
            panel.postToPanel({ command: 'recipeData', recipe: loadRecipe(), renderSequence: 3 });
            panel.postToPanel({ command: 'rendered' });
            const accountCard = panel.treeCards()[0];
            panel.chooseTreeCard(accountCard);
            panel.findAll(accountCard, 'treeCustomize')[0].dispatch('click');
            return panel;
        };

        it('draws each object as a two-line row header: ✕, the chain, the chevron, the name and its count first, an open object\'s Remove every field last (#711), then its lookups', () => {

            const panel = openCustomizeModal();
            const objectRows = panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeObject');
            const hasClass = (element: any, className: string) => element.className.split(' ').includes(className);

            expect(objectRows.map((rowElement: any) => panel.findAll(rowElement, 'customTreecipeObjectName')[0].textContent)).toEqual(['Account', 'Contact', 'OtherChildObject__c']);
            objectRows.forEach((rowElement: any) => {
                expect(hasClass(rowElement, 'sdtRowHeader')).toBe(true);
                const [primaryLine, detailLine] = rowElement.children;
                expect(hasClass(primaryLine, 'sdtRowHeaderPrimary')).toBe(true);
                const isOpen = panel.findAll(rowElement, 'customTreecipeChevron')[0].attributes['aria-expanded'] === 'true';
                expect(primaryLine.children.map((childElement: any) => childElement.className.split(' ').find((className: string) => className.startsWith('customTreecipe'))))
                    .toEqual(['customTreecipeRemove', 'customTreecipeChain', 'customTreecipeChevron', 'customTreecipeObjectName', 'customTreecipeFieldCount', ...( isOpen ? ['customTreecipeRemoveEveryField'] : [] )]);
                expect(hasClass(detailLine, 'sdtRowHeaderDetail')).toBe(true);
                expect(panel.findAll(detailLine, 'customTreecipeLookups')).toHaveLength(1);
            });

        });

        it('draws an open object\'s fields in a bordered row box, one treeField per field, ✕ first', () => {

            const panel = openCustomizeModal();
            const [fieldsBox] = panel.findAll(panel.cockpitDialogHostElement, 'treeFieldsBox');

            expect(fieldsBox.tagName).toBe('ul');
            expect(fieldsBox.children.length).toBeGreaterThan(0);
            fieldsBox.children.forEach((fieldElement: any) => {
                expect(fieldElement.className.split(' ')).toContain('treeField');
                expect(fieldElement.children[0].className.split(' ')).toContain('customTreecipeRemove');
            });

        });

        it('the review Save opens draws a changed object as a two-line row header and its removed fields in a bordered row box (#840)', () => {

            const panel = openCustomizeModal();
            const dialog = panel.cockpitDialogHostElement;
            panel.findAll(dialog, 'customTreecipeRemove').find((buttonElement: any) => buttonElement.attributes['aria-label'] === 'Remove Contact.LastName from the new recipe').dispatch('click');
            const previewRequest: any = [...panel.postedHostMessages].reverse().find((hostMessage: any) => hostMessage.command === 'previewCustomTreecipe');
            panel.postToPanel({
                command: 'customTreecipePreview', renderSequence: 3, treeKey: 'Account-thru-OtherChildObject__c', previewSequence: previewRequest.previewSequence,
                outOfRunExclusions: [], keptObjectCount: 3, objectCount: 3, folderName: 'custom-Account-thru-OtherChildObject__c', objectSelection: { exclusions: [], disabledLookups: [] }
            });
            panel.findAll(dialog, 'customTreecipeSave')[0].dispatch('click');
            panel.findAll(dialog, 'customTreecipeReviewFieldsToggle')[0].dispatch('click');

            const [reviewRow] = panel.findAll(dialog, 'customTreecipeReviewObject');
            expect(reviewRow.className.split(' ')).toContain('sdtRowHeader');
            expect(reviewRow.children.map((lineElement: any) => lineElement.className.split(' ')[0])).toEqual(['sdtRowHeaderPrimary', 'sdtRowHeaderDetail']);
            const [removedFieldsBox] = panel.findAll(dialog, 'customTreecipeReviewFields');
            expect(removedFieldsBox.tagName).toBe('ul');
            expect(removedFieldsBox.className.split(' ')).toContain('treeFieldsBox');
            expect(removedFieldsBox.children.map((fieldElement: any) => [fieldElement.className.split(' ')[0], fieldElement.textContent])).toEqual([['treeField', 'LastName']]);

        });

    });

    describe('a branch\'s field counts (#769)', () => {

        it('draws an opened object\'s fields in a bordered row box: one treeField per field, its header the shared field row header, the count after the markers', () => {

            const branchesRoot = path.join(__dirname, 'mocks', 'branchesWorkspace');
            const branchesRecipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(branchesRoot, 'treecipe', 'GeneratedRecipes')),
                branchesRoot, 'recipe-2026-11-20T10-00-00').recipeViewModel;
            const panel = runPanelScript({});
            panel.postToPanel({ command: 'recipeData', recipe: branchesRecipe, renderSequence: 3 });
            panel.postToPanel({ command: 'rendered' });
            panel.expandAllTrees();
            const sharedCard = panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeTitle')[0].textContent === 'Account-thru-Case');
            panel.openTab(sharedCard, 'Branches');
            panel.postToPanel({ command: 'treeBranchChoices', renderSequence: 3, treeKey: 'Account-thru-Case', markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: [] });
            panel.postToPanel({ command: 'treeBranchHeat', renderSequence: 3, treeKey: 'Account-thru-Case', orgLabel: 'qa', rootObjectApiName: 'Account', whereClause: '', isRootSampled: false,
                objectCounts: [{ objectApiName: 'Account', status: 'counted', recordCount: 2, isUnderPartialSet: false }, { objectApiName: 'Case', status: 'counted', recordCount: 2, isUnderPartialSet: false }] });
            panel.postToPanel({ command: 'treeBranchFieldHeat', renderSequence: 3, treeKey: 'Account-thru-Case', orgLabel: 'qa',
                objectCounts: [{ objectApiName: 'Case', status: 'counted', recordCount: 2, isUnderPartialSet: false, fieldCounts: [{ fieldApiName: 'Subject', status: 'counted', filledCount: 1 }] }] });
            const tabPanel = panel.tabPanelOf(sharedCard, 'treeBranches');
            panel.findAll(tabPanel, 'treeBranchFieldsToggle')[0].dispatch('click');

            const [fieldsBox] = panel.findAll(panel.tabPanelOf(sharedCard, 'treeBranches'), 'treeFieldsBox');
            expect(fieldsBox.children.length).toBeGreaterThan(0);
            fieldsBox.children.forEach((fieldElement: any) => {
                expect(fieldElement.className.split(' ')).toContain('treeField');
                const [headerElement] = fieldElement.children;
                // ✎ AND "Faker?" (#808) COME FIRST, AS ON THE TREECIPE TAB'S ROW
                const headerClassNames = headerElement.children.map((childElement: any) => childElement.className.split(' '));
                const editButtonCount = headerClassNames.findIndex((classNames: string[]) => !classNames.includes('sdtButton'));
                expect(headerClassNames.slice(editButtonCount).map((classNames: string[]) => classNames[0])).toEqual(['treeFieldName', 'fieldType', 'treeFieldTrailing']);
                expect(headerClassNames.slice(0, editButtonCount).every((classNames: string[]) => classNames.includes('treeFieldFixedValue') || classNames.includes('treeFieldFakerPicker'))).toBe(true);
                expect(headerElement.children.at(-1).children.at(-1).className.split(' ')).toContain('treeBranchFieldCount');
            });

        });

    });

    describe('the Feature Flags page (#867)', () => {

        it('draws each flag as a two-line row header: its label and switch first, then its description and default', () => {

            const panel = runPanelScript();
            const flagRows = panel.findAll(panel.cockpitFeatureFlagsElement, 'featureFlagRow');

            expect(flagRows.length).toBeGreaterThan(0);
            flagRows.forEach((flagRow: any) => {
                expect(flagRow.className.split(' ')).toContain('sdtRowHeader');
                expect(flagRow.children.map((lineElement: any) => lineElement.className.split(' ')[0])).toEqual(['sdtRowHeaderPrimary', 'sdtRowHeaderDetail']);
                expect(flagRow.children[0].children.map((childElement: any) => childElement.className.split(' ').find((className: string) => className.startsWith('featureFlag')))).toEqual(['featureFlagLabel', 'featureFlagSwitch']);
                expect(flagRow.children[1].children.map((childElement: any) => childElement.className.split(' ')[0])).toEqual(['featureFlagDescription', 'featureFlagDefault']);
            });

        });

    });

    describe('a "Faker?" list (#734)', () => {

        it('draws each entry as a two-line row header: the label that picks it and its category, then its expression and example', () => {

            const panel = runPanelScript({});
            const recipe = loadRecipe();
            recipe.trees.forEach(tree => { tree.fakerService = 'faker-js'; });
            panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 3 });
            panel.postToPanel({ command: 'rendered' });
            panel.expandAllTrees();
            panel.objectElements().forEach((objectElement: any) => panel.expandObject(objectElement));
            const fakerButton = panel.findAll(panel.cockpitBodyElement, 'treeFieldFakerPicker').find((buttonElement: any) => !buttonElement.disabled);
            fakerButton.dispatch('click');
            const entryElements = panel.findAll(panel.cockpitBodyElement, 'fakerPickerEntry');
            const hasClass = (element: any, className: string) => element.className.split(' ').includes(className);

            expect(entryElements.length).toBeGreaterThan(0);
            entryElements.forEach((entryElement: any) => {
                const [primaryLine, detailLine] = entryElement.children;
                expect(hasClass(entryElement, 'sdtRowHeader')).toBe(true);
                expect(entryElement.children).toHaveLength(2);
                expect(hasClass(primaryLine, 'sdtRowHeaderPrimary')).toBe(true);
                expect(primaryLine.children.map((childElement: any) => childElement.className.split(' ').find((className: string) => className.startsWith('fakerPicker')))).toEqual(['fakerPickerPick', 'fakerPickerCategory']);
                expect(hasClass(detailLine, 'sdtRowHeaderDetail')).toBe(true);
                expect(detailLine.children.map((childElement: any) => childElement.className.split(' ').find((className: string) => className.startsWith('fakerPicker')))).toEqual(['fakerPickerExpression', 'fakerPickerExample']);
            });

        });

    });

    describe('a Previously Used Data Sets row', () => {

        it('is two lines: ☆, ✎, the name and the actions first, then the ▸ with when and how it was made', () => {

            const { panel, rows } = drawLeadDatasets();

            expect(rows.length).toBeGreaterThan(0);
            rows.forEach((rowElement: any) => {
                const [header] = panel.findAll(rowElement, 'treeDatasetHeader');
                expect(header.className.split(' ')).toContain('sdtRowHeader');
                expect(header.children.map((lineElement: any) => lineElement.className)).toEqual(['sdtRowHeaderPrimary', 'sdtRowHeaderDetail']);

                const [primaryLine, detailLine] = header.children;
                const hasClass = (element: any, className: string) => element.className.split(' ').includes(className);
                expect(hasClass(primaryLine.children[0], 'treeDatasetFavorite')).toBe(true);
                ['treeDatasetRename', 'treeDatasetName', 'treeDatasetOpen', 'treeDatasetInsert'].forEach(className => {
                    expect({ className, count: panel.findAll(primaryLine, className).length }).toEqual({ className, count: 1 });
                });
                expect(hasClass(detailLine.children[0], 'treeDatasetJourneyToggle')).toBe(true);
                ['treeDatasetDate', 'treeDatasetBackend', 'treeDatasetFolder'].forEach(className => {
                    expect({ className, count: panel.findAll(detailLine, className).length }).toEqual({ className, count: 1 });
                });
                expect(panel.findAll(detailLine, 'treeDatasetInsert')).toEqual([]);
                expect(panel.findAll(primaryLine, 'treeDatasetDate')).toEqual([]);
            });

        });

        it('starts both lines at the same inset, so the ▸ sits under ☆', () => {

            const styleSheet = styleSheetOf(shellHtml());

            expect(styleSheet).toContain('.sdtRowHeaderPrimary, .sdtRowHeaderDetail { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.5rem; }');
            expect(styleSheet).not.toMatch(/\.sdtRowHeader(Primary|Detail)\s*\{[^}]*(padding|margin)/);

        });

    });

});
