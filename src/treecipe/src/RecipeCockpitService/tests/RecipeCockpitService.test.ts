import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

jest.mock('vscode', () => ({
    window: { createWebviewPanel: jest.fn(), withProgress: jest.fn() },
    commands: { executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    ProgressLocation: { Notification: 15 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import {
    RecipeCockpitService,
    RECIPE_COCKPIT_VIEW_TYPE,
    RECIPE_COCKPIT_ISSUES_URL,
    RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL,
    RECIPE_COCKPIT_GENERATE_TREECIPE_COMMAND,
    RECIPE_COCKPIT_INSERT_DATASET_COMMAND
} from '../RecipeCockpitService';
import {
    RECIPE_COCKPIT_RUN_PICKER_LABEL,
    RECIPE_COCKPIT_GENERATE_TREECIPE_ACTION_LABEL,
    RECIPE_COCKPIT_GENERATE_TREECIPE_RUNNING_LABEL,
    RECIPE_COCKPIT_TREE_TABS
} from '../RecipeCockpitShellConstants';
import {
    RECIPE_COCKPIT_AUTO_EXPAND_OBJECT_LIMIT,
    RECIPE_COCKPIT_AUTO_EXPAND_ROW_BUDGET
} from '../RecipeCockpitNavigationConstants';
import {
    RECIPE_COCKPIT_INSERT_ACTION_LABEL,
    RECIPE_COCKPIT_CHOOSE_INSERT_ORG_NOTE,
    RECIPE_COCKPIT_CANNOT_INSERT_PREFIX
} from '../RecipeCockpitDataOrgConstants';
import { RECIPE_COCKPIT_TOGGLE_COLLAPSED_GLYPH_PATH } from '../RecipeCockpitPanelConstants';
import { RECIPE_COCKPIT_PICKLIST_EDIT_VALUES_LABEL } from '../RecipeCockpitFieldRowsConstants';
import {
    RECIPE_COCKPIT_INSERT_RUNNING_LABEL,
    RECIPE_COCKPIT_ORG_CONNECTION_CHECK_INSERT_REASON
} from '../RecipeCockpitDatasetsTabConstants';
import {
    RECIPE_COCKPIT_TREE_DATA_MISSING_NOTICE,
    RECIPE_COCKPIT_UNGROUPED_TREE_TITLE,
    RECIPE_COCKPIT_NO_RUN_MESSAGE
} from '../RecipeCockpitModelBuild';
import { RECIPE_COCKPIT_LOAD_FAILED_ADVICE, RECIPE_COCKPIT_LOAD_NOT_DRAWN_MESSAGE, RECIPE_COCKPIT_LOAD_STEPS } from '../RecipeCockpitLoadProgressConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RecipeCockpitTreeSelectionStore } from '../RecipeCockpitTreeSelectionStore';
import {
    IRecipeCockpitLoadedRecipe,
    IRecipeCockpitPanelState,
    IRecipeCockpitRecipeViewModel,
    RecipeCockpitPaletteToken
} from '../RecipeCockpitViewModel';
import { RecipeCockpitTreecipeDataOrgs } from '../RecipeCockpitTreecipeDataOrgs';
import {
    RECIPE_COCKPIT_DATASET_INSERT_BUSY_REFUSAL,
    RECIPE_COCKPIT_DATASET_INSERT_NO_ORG_REFUSAL,
    RECIPE_COCKPIT_DATASET_INSERT_NOT_SANDBOX_REFUSAL,
    RECIPE_COCKPIT_DATASET_INSERT_SELECTION_CHANGED_REFUSAL,
    RecipeCockpitDatasetsHost
} from '../RecipeCockpitDatasetsHost';
import { RecipeCockpitTreeHistory } from '../RecipeCockpitTreeHistory';
import { runPanelScript } from './RecipeCockpitPanelHarness';
import { DatasetSourceService, DATASET_COLLECTIONS_API_FOLDER_NAME, IDatasetListing, IDatasetSourceReadResult } from '../../DatasetSourceService/DatasetSourceService';
import { ConfigurationService } from '../../ConfigurationService/ConfigurationService';
import { INormalizedOrgField, INormalizedOrgObjectDescribe } from '../../SalesforceOrgService/SalesforceOrgService';
import { SalesforceOrgService } from '../../SalesforceOrgService/SalesforceOrgService';
import { SfdxProjectService } from '../../SfdxProjectService/SfdxProjectService';
import { VSCodeWorkspaceService } from '../../VSCodeWorkspace/VSCodeWorkspaceService';
import { ErrorHandlingService } from '../../ErrorHandlingService/ErrorHandlingService';
import { RECIPE_COCKPIT_PANEL_STYLESHEET } from '../RecipeCockpitPanelStylesheet.generated';
import { COCKPIT_KIT_CUSTOM_PROPERTIES } from '../../CockpitKit/CockpitKitStylesheet';
import {
    RECIPE_COCKPIT_CUSTOM_PROPERTIES,
    RECIPE_COCKPIT_PALETTE,
    RECIPE_COCKPIT_PENDING_ACKNOWLEDGEMENT,
    RecipeCockpitShell,
    RECIPE_COCKPIT_PANEL_TITLE
} from '../RecipeCockpitShell';
import { RecipeCockpitDrawnModel } from '../RecipeCockpitDrawnModel';

const MOCK_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'workspace');
const MOCK_GENERATED_RECIPES_PATH = path.join(MOCK_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes');
const LATEST_RUN_FOLDER_NAME = 'recipe-2026-09-04T11-22-07';
const FAKER_JS_RUN_FOLDER_NAME = 'recipe-fakerjs-2026-09-01T08-00-00';
// A WORKSPACE OF ITS OWN, SO ITS RUNS DO NOT CHANGE WHICH RUN IS LATEST IN THE ONE ABOVE
const TREE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');
const TREE_RUN_FOLDER_NAME = 'recipe-2026-09-20T10-00-00';
const LEGACY_TREE_RUN_FOLDER_NAME = 'recipe-2026-09-01T00-00-00';
// THE TREE WORKSPACE'S RUNS, PLUS A FAKER-JS RUN WHOSE WRAPPER IS UNREADABLE AND A FakeDataSets FOLDER OF EVERY KIND OF DATA SET
const HISTORY_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'historyWorkspace');
const HISTORY_GENERATED_RECIPES_PATH = path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes');
const HISTORY_CURRENT_RUN = 'recipe-2026-09-20T10-00-00';
const LATEST_RECIPE_FILE_PATH = path.join(
    MOCK_GENERATED_RECIPES_PATH,
    LATEST_RUN_FOLDER_NAME,
    'Account-thru-Contact',
    'recipe--Account-thru-Contact-2026-09-04T11-22-07.yml'
);

function buildOrgField(fieldApiName: string, fieldType: string, overrides: Partial<INormalizedOrgField> = {}): INormalizedOrgField {

    return {
        fieldApiName: fieldApiName,
        fieldLabel: fieldApiName,
        fieldType: fieldType,
        length: 0,
        precision: 0,
        scale: 0,
        picklistValues: [],
        controllingField: '',
        referenceTo: [],
        isNillable: true,
        isCreateable: true,
        isUpdateable: true,
        isCalculated: false,
        isAutoNumber: false,
        isDefaultedOnCreate: false,
        isNameField: false,
        ...overrides
    };

}

const buildOrgPicklistValue = (value: string, isActive = true) => ({ value: value, label: value, isActive: isActive, isDefault: false });

/*
    The fixture run's Account as an org would describe it, with one of every status against the
    recipe: Name matches, Industry has gained Retail and lost Banking, Number_of_Contacts__c is text
    in the org, Legacy_Code__c is gone, Rating__c is new, and Id is a field no recipe can write.
*/
const ACCOUNT_ORG_DESCRIBE: INormalizedOrgObjectDescribe = {
    objectApiName: 'Account',
    objectLabel: 'Account',
    isCreateable: true,
    isUpdateable: true,
    fields: [
        buildOrgField('Id', 'id', { isCreateable: false }),
        buildOrgField('Name', 'string'),
        buildOrgField('Industry', 'picklist', { picklistValues: [buildOrgPicklistValue('Agriculture'), buildOrgPicklistValue('Retail'), buildOrgPicklistValue('Mining', false)] }),
        buildOrgField('Industry_Group__c', 'picklist', { controllingField: 'Industry' }),
        buildOrgField('Number_of_Contacts__c', 'string'),
        buildOrgField('Rating__c', 'picklist')
    ]
};

const RECIPE_PICKLIST_VALUES = new Map([['Account', new Map([['Industry', ['Agriculture', 'Banking']]])]]);

function buildRecipeViewModel(overrides: Partial<IRecipeCockpitRecipeViewModel> = {}): IRecipeCockpitRecipeViewModel {

    return {
        runs: [{ runFolderName: LATEST_RUN_FOLDER_NAME, label: 'latest run' }],
        selectedRunFolderName: LATEST_RUN_FOLDER_NAME,
        objects: [],
        trees: [],
        notices: [],
        emptyStateMessage: '',
        ...overrides
    };

}

// AN ORG SELECTED HERE HAS NO LOCAL AUTHORIZATION READ FOR ITS LABEL (#458, #499); RecipeCockpitDataByOrg.test.ts COVERS THE LABEL
beforeEach(() => {
    jest.spyOn(SalesforceOrgService, 'readScratchOrgDetail').mockResolvedValue(undefined);
});

describe('RecipeCockpitService', () => {

    describe('buildContentSecurityPolicy', () => {

        it('allows only the nonced inline style and script and no remote content at all', () => {

            const actualContentSecurityPolicy = RecipeCockpitShell.buildContentSecurityPolicy('testNonce');

            expect(actualContentSecurityPolicy).toContain(`default-src 'none'`);
            expect(actualContentSecurityPolicy).toContain(`style-src 'nonce-testNonce'`);
            expect(actualContentSecurityPolicy).toContain(`script-src 'nonce-testNonce'`);
            // NEITHER FALLS BACK TO default-src, SO BOTH ARE NAMED EXPLICITLY
            expect(actualContentSecurityPolicy).toContain(`form-action 'none'`);
            expect(actualContentSecurityPolicy).toContain(`base-uri 'none'`);
            expect(actualContentSecurityPolicy).not.toContain('http');

        });

    });

    describe('buildNonce', () => {

        it('builds a distinct alphanumeric nonce on each call', () => {

            const firstNonce = RecipeCockpitShell.buildNonce();
            const secondNonce = RecipeCockpitShell.buildNonce();

            expect(firstNonce).toMatch(/^[A-Za-z0-9]{32}$/);
            expect(firstNonce).not.toBe(secondNonce);

        });

    });

    describe('buildWebviewShellHtml', () => {

        it('carries the content security policy meta and nonces every inline block it emits', () => {

            const actualShellHtml = RecipeCockpitShell.buildWebviewShellHtml('testNonce');

            expect(actualShellHtml).toContain(
                `<meta http-equiv="Content-Security-Policy" content="${RecipeCockpitShell.buildContentSecurityPolicy('testNonce')}">`
            );
            expect(actualShellHtml).toContain('<style nonce="testNonce">');
            expect(actualShellHtml).toContain('<script nonce="testNonce">');

        });

        // AN UN-NONCED INLINE BLOCK IS SILENTLY DEAD UNDER THE CSP, SO EVERY ONE IS COUNTED RATHER THAN SPOT CHECKED
        it('emits no inline style or script block without a nonce', () => {

            const actualShellHtml = RecipeCockpitShell.buildWebviewShellHtml('testNonce');

            const inlineBlockOpenings = actualShellHtml.match(/<(style|script)\b[^>]*>/g) ?? [];

            expect(inlineBlockOpenings).not.toBeEmpty();
            inlineBlockOpenings.forEach(inlineBlockOpening => {
                expect(inlineBlockOpening).toContain('nonce="testNonce"');
            });

        });

        it('references no external asset of any kind', () => {

            const actualShellHtml = RecipeCockpitShell.buildWebviewShellHtml('testNonce');

            expect(actualShellHtml).not.toMatch(/\ssrc="/);
            expect(actualShellHtml).not.toMatch(/<link\b/);
            // THE ONE URL IS THE SVG NAMESPACE createElementNS NAMES THE TREE GLYPH BY (#219) -- AN IDENTIFIER, NEVER FETCHED
            expect(actualShellHtml.match(/https?:\/\/[^'"\s]*/g)).toEqual(['http://www.w3.org/2000/svg']);
            // DECLARED ONCE, BY THE KIT'S BUNDLED ELEMENTS MODULE (#638); THE SCRIPT BINDS IT FROM THE BUNDLE
            expect(actualShellHtml).toContain('var SVG_NAMESPACE = "http://www.w3.org/2000/svg";');

        });

        /*
            The builder takes a nonce and nothing else, and that signature is the guarantee: a
            recipe value can only reach the template through a parameter.
        */
        it('takes the nonce as its only parameter', () => {

            expect(RecipeCockpitShell.buildWebviewShellHtml.length).toBe(1);

        });

        // WRITING THROUGH innerHTML ANYWHERE IS WHAT WOULD RE-OPEN A MARKUP CONTEXT FOR A RECIPE VALUE
        it('writes nothing through innerHTML or outerHTML', () => {

            const actualShellHtml = RecipeCockpitShell.buildWebviewShellHtml('testNonce');

            expect(actualShellHtml).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);

        });

        // PINS THE MARKUP THE FAKE DOM BELOW ANSWERS getElementById WITH
        it('declares the status line and the body the panel script addresses', () => {

            const actualShellHtml = RecipeCockpitShell.buildWebviewShellHtml('testNonce');

            expect(actualShellHtml).toContain(`<title>${RECIPE_COCKPIT_PANEL_TITLE}</title>`);
            expect(actualShellHtml).toContain(`<div id="loadStatus" class="loadStatus">${RECIPE_COCKPIT_PENDING_ACKNOWLEDGEMENT}</div>`);
            expect(actualShellHtml).toContain('<div id="cockpitBody"></div>');

        });

    });

    describe('the cockpit palette', () => {

        const FONT_VARIABLES_FOLLOWING_THE_EDITOR = ['--vscode-font-family', '--vscode-editor-font-family', '--vscode-font-size'];

        const TEXT_TOKENS: RecipeCockpitPaletteToken[] = ['text', 'muted', 'accent', 'added', 'removed', 'changed'];
        // #434: THE HEADER IS NAVY, SO IT IS NOT A BACKGROUND FOR THESE; WHAT IS DRAWN ON IT IS onHeader AND onHeaderMuted
        const BACKGROUND_TOKENS: RecipeCockpitPaletteToken[] = ['page', 'surface', 'rowHover', 'orgSection'];

        const TEXT_ON_BACKGROUND_PAIRS: [RecipeCockpitPaletteToken, RecipeCockpitPaletteToken][] = [
            ...TEXT_TOKENS.flatMap(textToken => BACKGROUND_TOKENS.map(backgroundToken =>
                [textToken, backgroundToken] as [RecipeCockpitPaletteToken, RecipeCockpitPaletteToken])),
            ['chipText', 'chipBg'],
            ['disabledText', 'disabledBg'],
            // THE BRANCHES TAB'S RECORD COUNT CELLS (#766)
            ['text', 'heatFew'], ['text', 'heatTens'], ['text', 'heatHundreds'], ['text', 'heatThousands'],
            ['onHeader', 'header'],
            ['onHeaderMuted', 'header'],
            // THE FIELD MARKERS' LETTERS ON THEIR CIRCLES (#747): THE SOLID R AND VR; THE OUTLINED R AND F ARE accent ON surface AND chipText ON chipBg, ALREADY HERE
            ['onHeader', 'accent'],
            ['surface', 'text'],
            ['onAction', 'action'],
            // A PRESSED "?" (#487): navy ON THE TITLE BAR'S LIGHT TEXT COLOUR
            ['onAction', 'onHeader'],
            // THE TREECIPES HEADING IS NAVY TEXT ON THE PAGE, THE TARGET ORG MANAGER HEADING ON ITS OWN TINT (#433, #434)
            ['header', 'page'],
            ['header', 'orgSection']
        ];

        const MINIMUM_TEXT_CONTRAST_RATIO = 4.5;

        // WCAG 2.x RELATIVE LUMINANCE OF AN sRGB #RRGGBB COLOUR
        const relativeLuminanceOf = (hexColour: string): number => {
            const [red, green, blue] = [1, 3, 5]
                .map(offset => parseInt(hexColour.substring(offset, offset + 2), 16) / 255)
                .map(channel => channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4));
            return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
        };

        const contrastRatioOf = (firstHexColour: string, secondHexColour: string): number => {
            const [lighter, darker] = [relativeLuminanceOf(firstHexColour), relativeLuminanceOf(secondHexColour)].sort((a, b) => b - a);
            return (lighter + 0.05) / (darker + 0.05);
        };

        const findContrastFailures = (palette: Readonly<Record<RecipeCockpitPaletteToken, string>>): string[] =>
            TEXT_ON_BACKGROUND_PAIRS
                .map(([textToken, backgroundToken]) => ({ textToken, backgroundToken, ratio: contrastRatioOf(palette[textToken], palette[backgroundToken]) }))
                .filter(pair => pair.ratio < MINIMUM_TEXT_CONTRAST_RATIO)
                .map(pair => `${pair.textToken} on ${pair.backgroundToken} (${pair.ratio.toFixed(2)}:1)`);

        const styleSheetOf = (shellHtml: string): string =>
            shellHtml.substring(shellHtml.indexOf('<style nonce="testNonce">'), shellHtml.indexOf('</style>'));

        const findThemeColourReads = (shellHtml: string): string[] =>
            (shellHtml.match(/var\(--vscode-[A-Za-z0-9-]+/g) ?? [])
                .map(variableRead => variableRead.substring('var('.length))
                .filter(variableName => !FONT_VARIABLES_FOLLOWING_THE_EDITOR.includes(variableName));

        it('defines every palette token as an --sdt- custom property on :root, valued from RECIPE_COCKPIT_PALETTE', () => {

            const rootBlock = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce')).match(/:root \{[^}]*\}/)?.[0] ?? '';

            // #434: NAVY, SOFT WHITE, CHARCOAL AND TEAL
            expect(RECIPE_COCKPIT_PALETTE).toEqual({
                page: '#F4F7F6', surface: '#FFFFFF', border: '#D5DDDB', header: '#1D3557',
                onHeader: '#F4F7F6', onHeaderMuted: '#C9D3E0',
                text: '#333333', muted: '#5C6470', accent: '#1D3557',
                action: '#06D6A0', onAction: '#1D3557', actionEdge: '#049C74',
                rowHover: '#E8F8F2', chipBg: '#E3F7EF', chipText: '#1D3557',
                added: '#15803D', removed: '#B91C1C', changed: '#B45309',
                disabledBg: '#E4E9E8', disabledText: '#4F5654',
                orgSection: '#EEF3FB',
                heatFew: '#E3F7EF', heatTens: '#BDEBD9', heatHundreds: '#8FDDC0', heatThousands: '#5FCFA6',
                excludedOverlay: 'rgba(148, 163, 184, 0.40)',
                dialogBackdrop: 'rgba(51, 51, 51, 0.55)'
            });
            expect(rootBlock).toContain('--sdt-page: #F4F7F6;');
            expect(rootBlock).not.toContain('--sdt-on-accent');
            expect(rootBlock).toContain('--sdt-on-header-muted: #C9D3E0;');
            expect(rootBlock).toContain('--sdt-on-action: #1D3557;');
            expect(rootBlock).toContain('--sdt-action-edge: #049C74;');
            expect(rootBlock).toContain('--sdt-row-hover: #E8F8F2;');
            expect(rootBlock).toContain('--sdt-chip-bg: #E3F7EF;');
            expect(rootBlock).toContain('--sdt-chip-text: #1D3557;');
            (Object.keys(RECIPE_COCKPIT_PALETTE) as RecipeCockpitPaletteToken[]).forEach(paletteToken => {
                expect(rootBlock).toContain(`${RecipeCockpitShell.buildPaletteCustomPropertyName(paletteToken)}: ${RECIPE_COCKPIT_PALETTE[paletteToken]};`);
            });

        });

        // THE PALETTE IS WRITTEN INTO THE NONCED STYLE BLOCK AS IS, SO A RUNTIME WRITE TO IT WOULD BE ONE INTO THE DOCUMENT
        it('is frozen, so nothing can change a value the shell writes into its stylesheet', () => {

            expect(Object.isFrozen(RECIPE_COCKPIT_PALETTE)).toBeTrue();

        });

        // A TYPO IN A var() READ FALLS BACK TO THE INHERITED VALUE SILENTLY, SO EVERY READ IS CHECKED AGAINST WHAT IS DEFINED
        // THE .css FILES (#644): A NAME NEITHER THE PALETTE NOR THE SHELL'S :root DEFINES WOULD DRAW NOTHING, SILENTLY
        it('reads no --sdt- property in its .css files that the palette, the kit or the cockpit does not write into :root', () => {

            const paletteNames = (Object.keys(RECIPE_COCKPIT_PALETTE) as RecipeCockpitPaletteToken[])
                .map(paletteToken => RecipeCockpitShell.buildPaletteCustomPropertyName(paletteToken));
            const valueNames = [...Object.keys(COCKPIT_KIT_CUSTOM_PROPERTIES), ...Object.keys(RECIPE_COCKPIT_CUSTOM_PROPERTIES)];
            const readPropertyNames = (RECIPE_COCKPIT_PANEL_STYLESHEET.match(/var\(--sdt-[A-Za-z-]+/g) ?? [])
                .map(variableRead => variableRead.substring('var('.length));
            const rootBlock = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce')).split(':root {')[1].split('    }')[0];

            expect(readPropertyNames).not.toBeEmpty();
            readPropertyNames.forEach(readPropertyName => expect([...paletteNames, ...valueNames]).toContain(readPropertyName));
            // EVERY VALUE THE SHELL WRITES IS READ, AND WRITTEN ONCE, FROM ITS CONSTANT
            valueNames.forEach(valueName => expect({ valueName, isRead: readPropertyNames.includes(valueName) }).toEqual({ valueName, isRead: true }));
            Object.entries({ ...COCKPIT_KIT_CUSTOM_PROPERTIES, ...RECIPE_COCKPIT_CUSTOM_PROPERTIES }).forEach(([valueName, value]) =>
                expect(rootBlock.split(`\n        ${valueName}: ${value};`)).toHaveLength(2));
            expect(paletteNames.filter(paletteName => valueNames.includes(paletteName))).toEqual([]);

        });

        /*
            #644: a colour written into a .css file would draw whatever the palette says. Every colour a
            rule sets reads var(--sdt-…); the one exception is the two shadow tints, which colour no
            text or surface and appear only inside a box-shadow.
        */
        const findHardCodedColours = (styleSheet: string): string[] => {
            const shadowTintFree = styleSheet.replace(/box-shadow:[^;]*;/g, shadowDeclaration => shadowDeclaration.replace(/rgba\(15, 23, 42, 0\.0[68]\)/g, ''));
            const colourLiterals = shadowTintFree.match(/#[0-9A-Fa-f]{3,8}(?![\w-])|\b(?:rgba?|hsla?)\([^)]*\)/g) ?? [];
            const namedColours = Array.from(shadowTintFree.matchAll(/(?:^|[\s;{])(?:color|background(?:-color)?|border(?:-[a-z]+)*|fill|stroke|outline(?:-color)?|text-decoration(?:-color)?|caret-color|accent-color)\s*:\s*([^;}]*)/g), match => match[1])
                .flatMap(value => value.match(/\b(?:white|black|red|green|blue|gray|grey|yellow|orange|navy|teal|purple|pink|silver)\b/g) ?? []);
            return [...colourLiterals, ...namedColours];
        };

        it('sets no colour in its .css files but through the palette, and fails on one that does', () => {

            // A COMMENT CAN NAME AN ISSUE (#434) OR A COLOUR IN WORDS; ONLY DECLARATIONS ARE READ
            const declarations = RECIPE_COCKPIT_PANEL_STYLESHEET.replace(/\/\*[\s\S]*?\*\//g, '');

            expect(findHardCodedColours(declarations)).toEqual([]);
            expect((declarations.match(/rgba\(15, 23, 42, 0\.0[68]\)/g) ?? []).length).toBeGreaterThan(0);
            expect(findHardCodedColours('    .treeCard { color: #1D3557; }')).toEqual(['#1D3557']);
            expect(findHardCodedColours('    .treeCard { background-color: rgba(0, 0, 0, 0.5); }')).toEqual(['rgba(0, 0, 0, 0.5)']);
            expect(findHardCodedColours('    .treeCard { border: 1px solid navy; }')).toEqual(['navy']);
            expect(findHardCodedColours('    .treeCard { border-color: navy; }')).toEqual(['navy']);
            expect(findHardCodedColours('    #cockpitOrgSection { color: var(--sdt-text); white-space: nowrap; }')).toEqual([]);
            expect(findHardCodedColours('    .a { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06); }')).toEqual([]);
            expect(findHardCodedColours('    .a { box-shadow: 0 0 0 2px #FF0000; }')).toEqual(['#FF0000']);

        });

        it('reads no VS Code theme colour, only the three editor font variables', () => {

            const actualShellHtml = RecipeCockpitShell.buildWebviewShellHtml('testNonce');

            expect(findThemeColourReads(actualShellHtml)).toEqual([]);
            FONT_VARIABLES_FOLLOWING_THE_EDITOR.forEach(fontVariable => expect(actualShellHtml).toContain(`var(${fontVariable})`));

        });

        it('fails the theme check when a VS Code colour variable is read', () => {

            const shellHtmlReadingTheTheme = RecipeCockpitShell.buildWebviewShellHtml('testNonce')
                .replace('</style>', '    .object { background-color: var(--vscode-editor-background); }\n</style>');

            expect(findThemeColourReads(shellHtmlReadingTheTheme)).toEqual(['--vscode-editor-background']);

        });

        it('styles the page, native controls and scrollbars from the palette rather than the theme', () => {

            const styleSheet = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce'));

            expect(styleSheet).toContain('color-scheme: light;');
            expect(styleSheet).toMatch(/html, body \{[^}]*color: var\(--sdt-text\);[^}]*background-color: var\(--sdt-page\);/);
            expect(styleSheet).toMatch(/::-webkit-scrollbar-thumb \{[^}]*var\(--sdt-border\)/);
            expect(styleSheet).toContain('scrollbar-color: var(--sdt-border) var(--sdt-page);');

        });

        it('draws each tree as a card, highlights rows and rings keyboard focus in the accent', () => {

            const styleSheet = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce'));
            const treeCardRule = styleSheet.match(/\.treeCard \{[^}]*\}/)?.[0] ?? '';

            expect(treeCardRule).toContain('background-color: var(--sdt-surface);');
            expect(treeCardRule).toContain('border: 1px solid var(--sdt-border);');
            expect(treeCardRule).toContain('border-radius: 8px;');
            expect(treeCardRule).toContain('box-shadow:');
            expect(styleSheet).toMatch(/\.treeObjectHeader:hover, \.treeField:hover \{ background-color: var\(--sdt-row-hover\); \}/);
            // THE CLASSIC LIST'S RULES WENT WITH IT
            expect(styleSheet).not.toMatch(/\.object \{|\.field \{|\.classicControls/);
            expect(styleSheet).toContain(':focus-visible { outline: 2px solid var(--sdt-accent);');

        });

        it('restyles the buttons with the accent, and styles no result line, since a run\'s result is a notification (#301)', () => {

            const styleSheet = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce'));

            // #363: THE FILLED STYLE IS ONE KIND, NOT A LIST OF BUTTON CLASSES
            // #434: A FILLED BUTTON IS TEAL WITH NAVY TEXT
            expect(styleSheet).toMatch(/\n\s*\.sdtButton-primary \{[^}]*color: var\(--sdt-on-action\);[^}]*background-color: var\(--sdt-action\);/);
            expect(styleSheet).not.toMatch(/\.treeInsertResult|\.treeInsertErrors|\.scratchOrgStatus|\.scratchOrgViewOutput/);
            // #266: THE COMPARE TAB'S DIFF BADGES, ROWS AND CONTROLS ARE GONE, WITH THEIR RULES
            expect(styleSheet).not.toMatch(/\.diff|\.dataObject|\.dataField|\.treeCompare|\.orgStatus|\.orgProgress|\.orgDescribe|\.statusFilter|\.dataTreeCount|\.describeIn/);
            expect(styleSheet).toMatch(/\.sdtButton-link \{[^}]*color: var\(--sdt-accent\);/);

        });

        // #363: THE SHARED RULE NAMES THE TWO BORDERED KINDS, AND NO BUTTON CLASS
        const COCKPIT_BUTTON_SELECTORS = ['.sdtButton-primary', '.sdtButton-secondary'];

        const ruleFor = (styleSheet: string, selectorPattern: string): string =>
            styleSheet.match(new RegExp('(^|\\n)\\s*' + selectorPattern + ' \\{[^}]*\\}'))?.[0] ?? '';

        // #209: EVERY BUTTON USED TO BE A BARE LINK ONE GLYPH TALL -- ONE SHARED RULE GIVES EACH A REAL, TWICE-AS-TALL TARGET
        it('sizes every cockpit button from one shared rule with a minimum height, padding and a visible border', () => {

            const styleSheet = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce'));
            const sharedButtonRule = styleSheet.match(/\n\s*(\.sdtButton-primary, \.sdtButton-secondary) \{([^}]*)\}/);

            expect(sharedButtonRule).not.toBeNull();
            const sharedSelectors = (sharedButtonRule as RegExpMatchArray)[1].split(',').map(selector => selector.trim());
            expect(sharedSelectors).toEqual(COCKPIT_BUTTON_SELECTORS);
            expect((sharedButtonRule as RegExpMatchArray)[2]).toContain('min-height: 2.25rem;');
            expect((sharedButtonRule as RegExpMatchArray)[2]).toMatch(/padding: 0\.4rem 0\.8rem;/);
            expect((sharedButtonRule as RegExpMatchArray)[2]).toContain('border: 1px solid var(--sdt-border);');
            // #263: THE FAVORITE (☆) BUTTON'S SIZE IS EVERY BUTTON'S DEFAULT, SET AFTER font: inherit SO IT IS NOT RESET
            expect((sharedButtonRule as RegExpMatchArray)[2]).toMatch(/font: inherit;\s*font-size: 1\.1em;/);
            // #151: "Wire to…" AND "Wire TODO lookups", AND #294's "Add <Parent> to recipe", ARE THE SMALL ROW BUTTONS RESET SELECTION IS
            // #363: THEY ARE secondary BUTTONS, SO THEIR FONT IS THE KIND'S; THEIR RULE ONLY MAKES THEM SMALLER
            const smallRowButtonRule = ruleFor(styleSheet, '\\.treeResetSelection, \\.treeWireLookup, \\.treeWireAllLookups, \\.treeAddParentObject');
            expect(smallRowButtonRule).toContain('min-height: 1.9rem;');
            expect(smallRowButtonRule).not.toMatch(/color|border|font/);
            expect(ruleFor(styleSheet, '\\.treeFavorite')).toContain('font-size: var(--sdt-glyph-size-large);');
            // #263: THE ⟳ GLYPH DRAWS SMALL IN MOST FONTS, SO IT IS SIZED ABOVE THE BUTTON'S OWN 1.1em
            expect(ruleFor(styleSheet, '\\.dataOrgRefreshIcon')).toContain('font-size: 1.5em;');
            // #343: ALL / NONE ARE HIDDEN, WITH THEIR RULES
            expect(styleSheet).not.toMatch(/\.treeFieldBulk/);
            // #263: REGENERATE RECIPE AND ITS NOTE ARE GONE, WITH THEIR RULES
            expect(styleSheet).not.toMatch(/\.regenerate/);
            // #293: ▶ Run Faker IS GONE, WITH EVERY RULE THAT NAMED IT
            expect(styleSheet).not.toMatch(/\.treeRunFaker/);
            // #217: 🔍, ITS CLEAR BUTTON, THE VIEW SWITCH AND THE DATA-BY-ORG VIEW'S CARDS ARE GONE, WITH THEIR RULES
            expect(styleSheet).not.toMatch(/\.treeScope|\.viewButton|\.dataTreeCard|\.dataTreeToggle|\.filterInput/);

        });

        // #374: THE HEADER NO LONGER FOLDS ITS CARD, SO IT IS NOT DRAWN AS SOMETHING TO CLICK
        // #540: ☆ AND ✎ MOVED TO THE START OF THE ROW, SO NOTHING PUSHES THEM TO THE END
        it('draws a tree header as a tall row tile with its actions at the start', () => {

            const styleSheet = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce'));
            const treeHeaderRule = ruleFor(styleSheet, '\\.treeHeader');

            expect(treeHeaderRule).toContain('min-height: 4rem;');
            expect(treeHeaderRule).not.toContain('cursor: pointer;');
            expect(treeHeaderRule).toContain('align-items: center;');
            expect(ruleFor(styleSheet, '\\.treeHeaderActions')).not.toContain('margin-left: auto;');

        });

        // #244 MADE THE ▸/▾ BIG ENOUGH TO READ AT A GLANCE; #277 GAVE THE PICKLIST'S THE SAME SIZE AND CENTRED ALL THREE
        // #343: THE PICKLIST'S IS A TEXT BUTTON NOW, OF ONE FIXED WIDTH
        // #398: IT MOVED UNDER THE FAKER VALUE, AND THE SPACER THAT KEPT ITS SLOT IN EVERY HEADER IS GONE
        // #374: A CARD HAS NO ▸ OF ITS OWN ANY MORE
        // #392: EVERY CHEVRON SHRANK TO ONE 1.6rem BOX, AND THE SECONDARY KIND'S 2.25rem MINIMUM NO LONGER HOLDS IT OPEN
        it('draws every chevron toggle as one centred 1.6rem box holding a 1.2rem glyph, the picklist button of one fixed width, and no spacer for it', () => {

            const styleSheet = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce'));
            const toggleBoxRule = ruleFor(styleSheet, '\\.chevronToggle');
            const toggleCentringRule = ruleFor(styleSheet, '\\.chevronToggle');
            expect(ruleFor(styleSheet, '\\.treeObjectToggle')).toBe('');
            expect(styleSheet).not.toContain('.treeToggle');
            const picklistWidthRule = ruleFor(styleSheet, '\\.picklistToggle');
            expect(styleSheet).not.toContain('picklistToggleSpacer');

            expect(picklistWidthRule).toContain('width: 7.5rem;');
            expect(picklistWidthRule).toContain('flex: none;');
            expect(picklistWidthRule).toContain('white-space: nowrap;');
            expect(styleSheet).not.toMatch(/\.picklistToggle[^{]*\{[^}]*height: 2\.6rem/);

            expect(toggleBoxRule).toContain('width: 1.6rem;');
            expect(toggleBoxRule).toContain('height: 1.6rem;');
            expect(toggleBoxRule).toContain('min-width: 0;');
            expect(toggleBoxRule).toContain('min-height: 0;');
            expect(styleSheet.indexOf(toggleBoxRule)).toBeGreaterThan(styleSheet.indexOf(ruleFor(styleSheet, '\\.sdtButton-primary, \\.sdtButton-secondary')));
            const toggleGlyphRule = ruleFor(styleSheet, '\\.toggleGlyph');
            expect(toggleGlyphRule).toContain('width: 1.2rem;');
            expect(toggleGlyphRule).toContain('height: 1.2rem;');
            expect(styleSheet).not.toMatch(/2\.6rem[^}]*\}[^{]*\.toggleGlyph|\.toggleGlyph \{[^}]*2\.1rem/);
            expect(toggleCentringRule).toContain('display: inline-flex;');
            expect(toggleCentringRule).toContain('align-items: center;');
            expect(toggleCentringRule).toContain('justify-content: center;');
            expect(toggleCentringRule).toContain('padding: 0;');
            // #307: AN OUTLINED CHEVRON, STROKED LIKE THE CHAIN LINK AND THE PIN, NOT A FILLED TRIANGLE
            const toggleGlyphPathRule = ruleFor(styleSheet, '\\.toggleGlyph path');
            expect(toggleGlyphPathRule).toContain('fill: none;');
            expect(toggleGlyphPathRule).toContain('stroke: var(--sdt-accent);');
            expect(toggleGlyphPathRule).toContain('stroke-linecap: round;');
            expect(toggleGlyphPathRule).toContain('stroke-linejoin: round;');
            // THE FONT TRIANGLE AT 3.3em IS GONE: IT SAT ON THE BASELINE, OFF CENTRE IN ITS BUTTON
            expect(styleSheet).not.toMatch(/font-size: 3\.3em;/);
            expect(ruleFor(styleSheet, '\\.treeObjectHeader, \\.treeFieldHeader')).toContain('align-items: center;');
            expect(ruleFor(styleSheet, '\\.treeObjectHeader')).toContain('align-items: center;');
            expect(ruleFor(styleSheet, '\\.treeHeader')).toContain('align-items: center;');

        });

        // A DISABLED BUTTON USED TO BE THE SAME BUTTON AT 60% OPACITY, WHICH READ AS NEARLY ENABLED WHILE FAKER RAN
        it('draws every disabled cockpit button in the disabled tokens with a not-allowed cursor', () => {

            const styleSheet = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce'));
            const disabledRule = styleSheet.match(/\n\s*([^{}\n]*\.sdtButton-primary:disabled[^{}\n]*) \{([^}]*)\}/);

            expect(disabledRule).not.toBeNull();
            const disabledSelectors = (disabledRule as RegExpMatchArray)[1].split(',').map(selector => selector.trim());
            // #363: ONE RULE PER KIND, SO A NEW BUTTON IS DISABLED IN THE SHARED STYLE BY ITS KIND ALONE
            expect(disabledSelectors).toEqual(['.sdtButton-primary:disabled', '.sdtButton-secondary:disabled']);
            expect((disabledRule as RegExpMatchArray)[2]).toContain('color: var(--sdt-disabled-text);');
            expect((disabledRule as RegExpMatchArray)[2]).toContain('background-color: var(--sdt-disabled-bg);');
            expect((disabledRule as RegExpMatchArray)[2]).toContain('cursor: not-allowed;');
            expect((disabledRule as RegExpMatchArray)[2]).toContain('opacity: 1;');
            expect(styleSheet).not.toMatch(/:disabled \{ opacity: 0\.6/);
            // THE SELECTED TAB KEEPS ITS ACCENT UNDERLINE UNDER THE POINTER
            expect(styleSheet).toContain('.treeTab:hover:not(:disabled):not(.selected) {');

        });

        // THE CHIP ALSO CARRIES .muted, SO ITS COLOUR MUST NOT DEPEND ON WHICH OF THE TWO RULES COMES LAST
        it('draws a field type as a chip whose rule outranks .muted', () => {

            const styleSheet = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce'));

            expect(styleSheet).toMatch(/\.treeFieldHeader \.fieldType \{[^}]*color: var\(--sdt-chip-text\);[^}]*background-color: var\(--sdt-chip-bg\);/);

        });

        // THE ADAPTER'S PARENT CHIP (#720) DRAWS WITH THE CHIP PAIR, AND ITS BUTTON IS THE primary KIND: BOTH PAIRS ARE HELD BELOW
        it('draws the Treecipe Adapter\'s parent chip with the chip text on the chip background', () => {

            const styleSheet = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce'));

            expect(styleSheet).toMatch(/\.updaterParentChip \{[^}]*color: var\(--sdt-chip-text\);[^}]*background-color: var\(--sdt-chip-bg\);/);
            expect(TEXT_ON_BACKGROUND_PAIRS).toContainEqual(['chipText', 'chipBg']);
            expect(TEXT_ON_BACKGROUND_PAIRS).toContainEqual(['onAction', 'action']);

        });

        it(`holds every text/background pair the stylesheet draws to at least ${MINIMUM_TEXT_CONTRAST_RATIO}:1`, () => {

            expect(TEXT_ON_BACKGROUND_PAIRS).toHaveLength(38);
            expect(findContrastFailures(RECIPE_COCKPIT_PALETTE)).toEqual([]);

        });

        // #434: TEAL IS A FILL AND AN EDGE, NEVER TEXT, AND WHAT IS DRAWN ON IT IS NAVY
        it('fails white on teal and teal on white, which is why neither is drawn', () => {

            expect(contrastRatioOf('#FFFFFF', RECIPE_COCKPIT_PALETTE.action)).toBeLessThan(MINIMUM_TEXT_CONTRAST_RATIO);
            expect(contrastRatioOf(RECIPE_COCKPIT_PALETTE.action, RECIPE_COCKPIT_PALETTE.surface)).toBeLessThan(MINIMUM_TEXT_CONTRAST_RATIO);
            expect(findContrastFailures({ ...RECIPE_COCKPIT_PALETTE, onAction: '#FFFFFF' })).toEqual(['onAction on action (1.89:1)', 'onAction on onHeader (1.08:1)']);

            const styleSheet = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce'));
            expect(styleSheet).not.toMatch(/(^|[^-])color: var\(--sdt-action(-edge)?\)/);
            // A GLYPH IS DRAWN IN TEAL ONLY ON THE NAVY TITLE BAR: THE GITHUB MARK WHILE HOVERED (1.89:1 ON WHITE IS UNDER A GRAPHIC'S 3:1)
            const tealGlyphRules = (styleSheet.match(/[^{}]*\{[^}]*(fill|stroke): var\(--sdt-action(-edge)?\)[^}]*\}/g) ?? []).map(rule => rule.trim());
            expect(tealGlyphRules).toEqual(['.cockpitChangelog:hover .githubGlyph path, .cockpitChangelog:focus-visible .githubGlyph path { fill: var(--sdt-action); }']);

        });

        it('draws the title bar and each tree header in navy with soft white text, and the section headings in navy', () => {

            const styleSheet = styleSheetOf(RecipeCockpitShell.buildWebviewShellHtml('testNonce'));

            expect(ruleFor(styleSheet, '\\.treeHeader')).toContain('color: var(--sdt-on-header);');
            expect(ruleFor(styleSheet, '\\.treeHeader')).toContain('background-color: var(--sdt-header);');
            expect(styleSheet).toContain('.treeHeader .muted { color: var(--sdt-on-header-muted); }');
            expect(styleSheet).toMatch(/\.cockpitHeader \{[^}]*color: var\(--sdt-on-header\);[^}]*background-color: var\(--sdt-header\);/);
            expect(styleSheet).toContain('.cockpitHeader :focus-visible, .treeHeader :focus-visible { outline-color: var(--sdt-action); }');
            expect(styleSheet).toContain('border-bottom: 2px solid var(--sdt-header); }');
            expect(styleSheet).toContain('.cockpitSectionTitle { font-weight: 600; font-size: 1.1em; color: var(--sdt-header); }');

        });

        /*
            #219: the tree icon is drawn in --sdt-accent (included) or --sdt-muted (excluded) on the
            row's surface or its hover; a graphic needs 3:1 (WCAG 1.4.11), and these hold text's 4.5.
            An excluded row's overlay is composited over both backgrounds, and its names in
            --sdt-text must still read at 4.5:1 through it.
        */
        describe('the excluded-object overlay and the tree icon (#219)', () => {

            const parseRgba = (rgbaColour: string): [number, number, number, number] => {
                const [red, green, blue, alpha] = (rgbaColour.match(/^rgba\((\d+), (\d+), (\d+), (0?\.\d+|1|0)\)$/) ?? []).slice(1).map(Number);
                return [red, green, blue, alpha];
            };

            const compositeOver = (overlayColour: string, backgroundHexColour: string): string => {
                const [red, green, blue, alpha] = parseRgba(overlayColour);
                const background = [1, 3, 5].map(offset => parseInt(backgroundHexColour.substring(offset, offset + 2), 16));
                return '#' + [red, green, blue]
                    .map((channel, index) => Math.round(channel * alpha + background[index] * (1 - alpha)).toString(16).padStart(2, '0'))
                    .join('');
            };

            it('is slate gray at 40%, an rgba the parser reads', () => {

                expect(RECIPE_COCKPIT_PALETTE.excludedOverlay).toBe('rgba(148, 163, 184, 0.40)');
                expect(parseRgba(RECIPE_COCKPIT_PALETTE.excludedOverlay)).toEqual([148, 163, 184, 0.4]);

            });

            it.each(['surface', 'rowHover'] as RecipeCockpitPaletteToken[])('keeps --sdt-text at 4.5:1 or more under the overlay on --sdt-%s', (backgroundToken) => {

                const overlaidBackground = compositeOver(RECIPE_COCKPIT_PALETTE.excludedOverlay, RECIPE_COCKPIT_PALETTE[backgroundToken]);

                expect(contrastRatioOf(RECIPE_COCKPIT_PALETTE.text, overlaidBackground)).toBeGreaterThanOrEqual(MINIMUM_TEXT_CONTRAST_RATIO);

            });

            // MEASURED, NOT ESTIMATED: THE ISSUE'S 5.01:1 WAS A LOWER BOUND; #434'S PALETTE GIVES 8.99:1 AND 8.45:1
            it('measures --sdt-text at 8.99:1 on the overlaid surface and 8.45:1 on the overlaid hover', () => {

                expect(compositeOver(RECIPE_COCKPIT_PALETTE.excludedOverlay, RECIPE_COCKPIT_PALETTE.surface)).toBe('#d4dae3');
                expect(contrastRatioOf(RECIPE_COCKPIT_PALETTE.text, compositeOver(RECIPE_COCKPIT_PALETTE.excludedOverlay, RECIPE_COCKPIT_PALETTE.surface)).toFixed(2)).toBe('8.99');
                expect(contrastRatioOf(RECIPE_COCKPIT_PALETTE.text, compositeOver(RECIPE_COCKPIT_PALETTE.excludedOverlay, RECIPE_COCKPIT_PALETTE.rowHover)).toFixed(2)).toBe('8.45');

            });

            /*
                #349: an in-panel confirmation dims the cockpit behind it with --sdt-dialog-backdrop. No
                text is drawn on the backdrop, so what has to hold is the dialog's own edge: its surface
                against the dimmed page, held to the 3:1 a boundary needs (WCAG 1.4.11).
            */
            it('composites the dialog backdrop over the page, and keeps the dialog surface at 3:1 or more against it (#349)', () => {

                expect(parseRgba(RECIPE_COCKPIT_PALETTE.dialogBackdrop)).toEqual([51, 51, 51, 0.55]);
                const dimmedPage = compositeOver(RECIPE_COCKPIT_PALETTE.dialogBackdrop, RECIPE_COCKPIT_PALETTE.page);
                expect(dimmedPage).toBe('#8a8b8b');
                expect(contrastRatioOf(RECIPE_COCKPIT_PALETTE.surface, dimmedPage)).toBeGreaterThanOrEqual(3);

            });

            const ICON_ON_BACKGROUND_PAIRS: [RecipeCockpitPaletteToken, RecipeCockpitPaletteToken][] = [
                // accent ON surface IS ALSO THE SELECTED TAB'S OUTLINE, AND muted ON surface THE SEARCH BOX'S MAGNIFIER (#373)
                ['accent', 'surface'], ['accent', 'rowHover'], ['muted', 'surface'], ['muted', 'rowHover'],
                // THE GITHUB MARK AT THE TOP RIGHT (#333) SITS ON THE PAGE, AND ON --sdt-surface WHILE HOVERED
                ['muted', 'page'], ['accent', 'page'],
                // #434: THE GITHUB MARK IS ON THE NAVY TITLE BAR, TEAL WHILE HOVERED, WHICH IS ALSO THE FOCUS RING THERE
                ['onHeaderMuted', 'header'], ['action', 'header'],
                // #449: AN IMPACTED ROW'S HALF-BROKEN LINK, ON A ROW AND A HOVERED ROW
                ['changed', 'surface'], ['changed', 'rowHover'],
                // THE RED STROKE ON A TREE ICON OF AN OBJECT WITH NO FIELDS SELECTED, ON A ROW AND A HOVERED ROW
                ['removed', 'surface'], ['removed', 'rowHover'],
                // THE SELECTED TAB'S OUTLINE AND ITS PANEL'S BORDER, AND A TICKED BOX'S EDGE
                ['actionEdge', 'surface'], ['actionEdge', 'rowHover'],
                // #738: THE FAKER SAMPLE DIE'S PIPS AND ITS PLAY TRIANGLE'S BORDER ON THE DIE'S MINT FACE (THE TRIANGLE'S WHITE FILL IS ITS BORDER'S INSIDE, NOT HOW IT IS SEEN), AND A DISABLED PENCIL OR DIE
                ['accent', 'chipBg'], ['text', 'chipBg'], ['disabledText', 'disabledBg']
            ];

            it.each(ICON_ON_BACKGROUND_PAIRS)('draws the icon in --sdt-%s on --sdt-%s at 3:1 or more', (iconToken, backgroundToken) => {

                expect(contrastRatioOf(RECIPE_COCKPIT_PALETTE[iconToken], RECIPE_COCKPIT_PALETTE[backgroundToken])).toBeGreaterThanOrEqual(3);

            });

            it('colours the icon only from those two tokens, and lays the overlay with a class rather than inline style', () => {

                const shellHtml = RecipeCockpitShell.buildWebviewShellHtml('testNonce');
                const styleSheet = styleSheetOf(shellHtml);

                expect(styleSheet).toContain('.treeGlyph path { fill: none; stroke: var(--sdt-accent);');
                expect(styleSheet).toContain('.treeGlyph.excluded path, .treeGlyph.autoExcluded path { stroke: var(--sdt-muted); }');
                expect(styleSheet).toMatch(/\.treeGlyph\.autoExcluded path \{ stroke-dasharray: [^;]+; \}/);
                expect(styleSheet).toContain('.treeGlyph.impacted path { stroke: var(--sdt-changed); }');
                expect(styleSheet).toMatch(/\.treeObject\.excluded::after \{[^}]*background-color: var\(--sdt-excluded-overlay\);[^}]*pointer-events: none;[^}]*z-index: 1;/);
                // THE ICON SITS ABOVE THE OVERLAY, SO IT STAYS CRISP AND CLICKABLE
                expect(styleSheet).toMatch(/\.treeObjectInclude \{[^}]*position: relative;[^}]*z-index: 2;/);
                // EITHER QUOTE: THE BUNDLED PANEL MODULES ARE esbuild'S OUTPUT, IN DOUBLE QUOTES (#638)
                const inlineStylePattern = /\.style\.|setAttribute\(['"]style['"]/;
                // THE ONE STYLE THE PANEL'S SCRIPT WRITES (#753): THE PINNED BARS' MEASURED OFFSETS, THROUGH PinnedBars.writeStyle AND NOWHERE ELSE
                const pinnedBarOffsetWrites = /styledElement\.style\.(?:setProperty|removeProperty)\(propertyName/g;
                expect(shellHtml.match(pinnedBarOffsetWrites)).toHaveLength(2);
                expect(shellHtml.replace(pinnedBarOffsetWrites, '')).not.toMatch(inlineStylePattern);
                // AND IT CATCHES THE BREAKAGE IN EITHER FORM: A STRING CALLER'S QUOTES OR THE BUNDLE'S
                ["element.setAttribute('style', 'color: red')", 'element.setAttribute("style", "color: red")', 'element.style.color = "red"']
                    .forEach(inlineStyle => expect(inlineStyle).toMatch(inlineStylePattern));
                expect(findThemeColourReads(shellHtml)).toEqual([]);

            });

        });

        // AN UNSELECTED TAB RESTS IN muted ON rowHover (#493), SO THAT PAIR IS A RESTING ONE, NOT ONLY A HOVER
        it('holds an unselected tab\'s resting text, muted on rowHover, to the minimum', () => {

            expect(TEXT_ON_BACKGROUND_PAIRS).toContainEqual(['muted', 'rowHover']);
            expect(contrastRatioOf(RECIPE_COCKPIT_PALETTE.muted, RECIPE_COCKPIT_PALETTE.rowHover)).toBeGreaterThanOrEqual(MINIMUM_TEXT_CONTRAST_RATIO);

        });

        it('names the pair that drops below the minimum when a palette value is changed', () => {

            const paletteWithTheOldMuted = { ...RECIPE_COCKPIT_PALETTE, muted: '#6B7280' };

            expect(findContrastFailures(paletteWithTheOldMuted)).toEqual([
                'muted on page (4.48:1)',
                'muted on rowHover (4.41:1)',
                'muted on orgSection (4.34:1)'
            ]);

        });

    });

    describe('findGeneratedRecipeRuns', () => {

        /*
            A faker-js run is prefixed "recipe-fakerjs-" and a snowfakery run "recipe-", so sorting
            the folder names would rank the older faker-js run first. The fixture is shaped to
            catch exactly that: the newer run is the snowfakery one.
        */
        it('lists every run carrying an objects wrapper, newest first by its timestamp rather than its name', () => {

            const actualRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(MOCK_GENERATED_RECIPES_PATH);

            expect(actualRuns.map(run => run.runFolderName)).toEqual([LATEST_RUN_FOLDER_NAME, FAKER_JS_RUN_FOLDER_NAME]);
            expect(actualRuns[0].generatedAtTimestamp).toBe('2026-09-04T11:22:07Z');
            expect(actualRuns[0].objectsWrapperFilePath).toBe(
                path.join(MOCK_GENERATED_RECIPES_PATH, LATEST_RUN_FOLDER_NAME, 'treecipeObjectsWrapper-2026-09-04T11-22-07.json')
            );

        });

        // THE 2026-09-10 FOLDER IS THE NEWEST ON DISK AND HAS NO WRAPPER; "notARun" HAS NO TIMESTAMP
        it('skips a folder with no objects wrapper and a folder that is not a run', () => {

            const actualRunFolderNames = RecipeCockpitModelBuild.findGeneratedRecipeRuns(MOCK_GENERATED_RECIPES_PATH).map(run => run.runFolderName);

            expect(actualRunFolderNames).not.toContain('recipe-2026-09-10T00-00-00');
            expect(actualRunFolderNames).not.toContain('notARun');

        });

        it('given no GeneratedRecipes folder, lists no runs', () => {

            expect(RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(MOCK_WORKSPACE_ROOT, 'doesNotExist'))).toEqual([]);

        });

    });

    describe('buildRunLabel', () => {

        it('names when the run was generated, in UTC, and which faker backend wrote it', () => {

            const [latestRun, fakerJsRun] = RecipeCockpitModelBuild.findGeneratedRecipeRuns(MOCK_GENERATED_RECIPES_PATH);

            expect(RecipeCockpitModelBuild.buildRunLabel(latestRun, true)).toBe('2026-09-04 11:22:07 UTC · snowfakery · latest');
            expect(RecipeCockpitModelBuild.buildRunLabel(fakerJsRun, false)).toBe('2026-09-01 08:00:00 UTC · faker-js');

        });

    });

    describe('buildRecipeViewModel', () => {

        it('given a generated run exists, loads the latest one and lists its objects in recipe order', () => {

            const actualRecipe = RecipeCockpitModelBuild.buildRecipeViewModel(MOCK_WORKSPACE_ROOT);

            expect(actualRecipe.selectedRunFolderName).toBe(LATEST_RUN_FOLDER_NAME);
            expect(actualRecipe.runs.map(run => run.runFolderName)).toEqual([LATEST_RUN_FOLDER_NAME, FAKER_JS_RUN_FOLDER_NAME]);
            /*
                User is a key the wrapper holds for a lookup, and RelationshipService lists it in the
                tree's RecipeFiles objects -- the fixture is that shape -- but no recipe was written
                for it, so it is not a recipe object.
            */
            expect(actualRecipe.objects.map(objectViewModel => objectViewModel.objectApiName)).toEqual(['Account', 'Contact']);
            expect(actualRecipe.emptyStateMessage).toBe('');

        });

        it('gives each object the recipe file and line it is written at', () => {

            const [accountObject, contactObject] = RecipeCockpitModelBuild.buildRecipeViewModel(MOCK_WORKSPACE_ROOT).objects;

            expect(accountObject.recipeFilePath).toBe(LATEST_RECIPE_FILE_PATH);
            expect(accountObject.lineNumber).toBe(7);
            expect(contactObject.lineNumber).toBe(24);

        });

        /*
            Name is a standard-field mapping written straight into the recipe, so it never becomes a
            FieldInfo in the wrapper. Legacy_Code__c is in the wrapper but not in the file.
        */
        it('orders fields as the file does, adds the ones only the file carries, and keeps the unlocated ones last', () => {

            const [accountObject] = RecipeCockpitModelBuild.buildRecipeViewModel(MOCK_WORKSPACE_ROOT).objects;

            expect(accountObject.fields.map(field => [field.fieldApiName, field.lineNumber])).toEqual([
                ['Name', 11],
                ['Industry', 12],
                ['Industry_Group__c', 13],
                ['Number_of_Contacts__c', 18],
                ['Legacy_Code__c', undefined]
            ]);

            const nameField = accountObject.fields[0];
            expect(nameField.isOnlyInRecipeFile).toBe(true);
            expect(nameField.recipeValue).toBe('${{fake.Company}}');
            expect(nameField.fieldType).toBe('');

        });

        it('carries each wrapper field\'s type, label, controlling field and faker expression', () => {

            const [accountObject] = RecipeCockpitModelBuild.buildRecipeViewModel(MOCK_WORKSPACE_ROOT).objects;
            const industryGroupField = accountObject.fields.find(field => field.fieldApiName === 'Industry_Group__c');
            const numberOfContactsField = accountObject.fields.find(field => field.fieldApiName === 'Number_of_Contacts__c');

            expect(industryGroupField).toEqual({
                fieldApiName: 'Industry_Group__c',
                fieldLabel: 'Industry Group',
                fieldType: 'Picklist',
                fieldTypeWithSize: 'Picklist',
                recipeValue: "if:\n    - choice:\n        when: ${{ Industry == 'Agriculture' }}\n        pick: Ag Co-op",
                controllingField: 'Industry',
                isOnlyInRecipeFile: false,
                lineNumber: 13,
                isPicklist: true
            });
            // THE BLOCK SCALAR INDICATOR AND ITS FILE INDENTATION ARE NOT PART OF THE EXPRESSION
            expect(numberOfContactsField.recipeValue).toBe('${{ random_number(min=0, max=999999) }}');

        });

        it('counts a wrapper field entry with no api name in a notice rather than rendering it', () => {

            const actualRecipe = RecipeCockpitModelBuild.buildRecipeViewModel(MOCK_WORKSPACE_ROOT);
            const contactObject = actualRecipe.objects[1];

            expect(contactObject.fields.map(field => field.fieldApiName)).toEqual(['LastName', 'AccountId']);
            expect(actualRecipe.notices).toEqual(['1 field entry in the objects wrapper had no field api name and is not shown.']);

        });

        it('given a run is requested, loads that run instead of the latest', () => {

            const actualRecipe = RecipeCockpitModelBuild.buildRecipeViewModel(MOCK_WORKSPACE_ROOT, FAKER_JS_RUN_FOLDER_NAME);

            expect(actualRecipe.selectedRunFolderName).toBe(FAKER_JS_RUN_FOLDER_NAME);
            expect(actualRecipe.objects.map(objectViewModel => objectViewModel.objectApiName)).toEqual(['Lead']);
            expect(actualRecipe.objects[0].fields[0]).toMatchObject({ fieldApiName: 'Company', lineNumber: 11 });

        });

        // A RUN DELETED BETWEEN THE RENDER AND THE CHOICE IS NOT A REASON TO SHOW NOTHING
        it('given a requested run is no longer on disk, loads the latest', () => {

            const actualRecipe = RecipeCockpitModelBuild.buildRecipeViewModel(MOCK_WORKSPACE_ROOT, 'recipe-1999-01-01T00-00-00');

            expect(actualRecipe.selectedRunFolderName).toBe(LATEST_RUN_FOLDER_NAME);
            expect(actualRecipe.notices[0]).toBe('The run "recipe-1999-01-01T00-00-00" is no longer on disk, so the latest run is shown instead.');

        });

        it('given no generated run exists, answers with the empty state that names Generate Treecipe', () => {

            const actualRecipe = RecipeCockpitModelBuild.buildRecipeViewModel(path.join(MOCK_WORKSPACE_ROOT, 'doesNotExist'));

            expect(actualRecipe).toEqual({ runs: [], selectedRunFolderName: '', objects: [], trees: [], notices: [], emptyStateMessage: RECIPE_COCKPIT_NO_RUN_MESSAGE });
            expect(RECIPE_COCKPIT_NO_RUN_MESSAGE).toContain('Generate Treecipe');

        });

        describe('given a run whose files are damaged', () => {

            let temporaryWorkspaceRoot: string;
            let runFolderPath: string;

            beforeEach(() => {
                temporaryWorkspaceRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'recipeCockpit-')));
                runFolderPath = path.join(temporaryWorkspaceRoot, 'treecipe', 'GeneratedRecipes', 'recipe-2026-01-01T00-00-00');
                fs.mkdirSync(runFolderPath, { recursive: true });
            });

            afterEach(() => {
                fs.rmSync(temporaryWorkspaceRoot, { recursive: true, force: true });
            });

            const writeObjectsWrapper = (objectsWrapperContent: string) => {
                fs.writeFileSync(path.join(runFolderPath, 'treecipeObjectsWrapper-2026-01-01T00-00-00.json'), objectsWrapperContent);
            };

            it('given a wrapper that is not json, keeps the run selector and says the wrapper could not be read', () => {

                writeObjectsWrapper('{ not json');

                const actualRecipe = RecipeCockpitModelBuild.buildRecipeViewModel(temporaryWorkspaceRoot);

                expect(actualRecipe.runs).toHaveLength(1);
                expect(actualRecipe.objects).toEqual([]);
                expect(actualRecipe.emptyStateMessage).toContain('could not be read');

            });

            it('given json that is not an objects wrapper, says so', () => {

                writeObjectsWrapper('[1, 2, 3]');

                expect(RecipeCockpitModelBuild.buildRecipeViewModel(temporaryWorkspaceRoot).emptyStateMessage).toContain('is not a Treecipe objects wrapper');

            });

            it('given a wrapper listing no objects, says so', () => {

                writeObjectsWrapper('{ "ObjectToObjectInfoMap": {} }');

                expect(RecipeCockpitModelBuild.buildRecipeViewModel(temporaryWorkspaceRoot).emptyStateMessage).toContain('lists no objects');

            });

            // A WRAPPER IS ON DISK AND A HAND EDIT CONTROLS IT, SO NO VALUE IS RENDERED WITHOUT ITS TYPE BEING CHECKED
            it('given values of the wrong type, renders them as empty rather than as whatever they were', () => {

                writeObjectsWrapper(JSON.stringify({
                    ObjectToObjectInfoMap: {
                        Account: { Fields: [{ fieldName: 'Industry', type: { nested: true }, recipeValue: 42, controllingField: ['Region'] }] }
                    }
                }));

                const [accountObject] = RecipeCockpitModelBuild.buildRecipeViewModel(temporaryWorkspaceRoot).objects;

                expect(accountObject.fields[0]).toMatchObject({ fieldApiName: 'Industry', fieldType: '', recipeValue: '', controllingField: '' });

            });

            it('given damaged RecipeFiles and object entries, reads what it can and counts every unreadable field', () => {

                writeObjectsWrapper(JSON.stringify({
                    ObjectToObjectInfoMap: {
                        Account: { Fields: [null, 'Industry', { fieldName: '' }, { fieldName: 'Industry' }] },
                        Contact: null,
                        Lead: 'not an object'
                    },
                    RecipeFiles: [null, { objects: 'Account' }, { objects: [42, 'Contact', 'Account', 'Account'] }]
                }));

                const actualRecipe = RecipeCockpitModelBuild.buildRecipeViewModel(temporaryWorkspaceRoot);

                // Contact HAS NO Fields AND NO RECIPE FILE CARRIES IT, SO IT IS A LOOKUP TARGET; Lead IS IN NEITHER LIST
                expect(actualRecipe.objects.map(objectViewModel => [objectViewModel.objectApiName, objectViewModel.fields.length])).toEqual([
                    ['Account', 1]
                ]);
                expect(actualRecipe.notices).toEqual(['3 field entries in the objects wrapper had no field api name and are not shown.']);

            });

            it('given an object with no Fields that a recipe file does carry, lists it with the fields the file has', () => {

                fs.writeFileSync(path.join(runFolderPath, 'recipe.yml'), '- object: Contact\n  fields:\n    LastName: x\n');
                writeObjectsWrapper(JSON.stringify({ ObjectToObjectInfoMap: { Contact: {} }, RecipeFiles: [{ objects: ['Contact'] }] }));

                const actualRecipe = RecipeCockpitModelBuild.buildRecipeViewModel(temporaryWorkspaceRoot);

                expect(actualRecipe.objects.map(objectViewModel => objectViewModel.objectApiName)).toEqual(['Contact']);
                expect(actualRecipe.objects[0].fields[0]).toMatchObject({ fieldApiName: 'LastName', isOnlyInRecipeFile: true });

            });

            it('given a wrapper not named for its run\'s timestamp, still reads it', () => {

                fs.writeFileSync(path.join(runFolderPath, 'treecipeObjectsWrapper-renamed.json'), JSON.stringify({
                    ObjectToObjectInfoMap: { Account: { Fields: [{ fieldName: 'Industry' }] } }
                }));

                const [actualRun] = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(temporaryWorkspaceRoot, 'treecipe', 'GeneratedRecipes'));

                expect(path.basename(actualRun.objectsWrapperFilePath)).toBe('treecipeObjectsWrapper-renamed.json');

            });

            // A FAKER-JS AND A SNOWFAKERY RUN IN THE SAME SECOND STILL COME BACK IN ONE ORDER, EVERY TIME
            it('given two runs with the same timestamp, orders them by folder name', () => {

                const fakerJsRunFolderPath = path.join(temporaryWorkspaceRoot, 'treecipe', 'GeneratedRecipes', 'recipe-fakerjs-2026-01-01T00-00-00');
                fs.mkdirSync(fakerJsRunFolderPath);
                fs.writeFileSync(path.join(fakerJsRunFolderPath, 'treecipeObjectsWrapper-2026-01-01T00-00-00.json'), '{}');
                writeObjectsWrapper('{}');

                const actualRunFolderNames = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(temporaryWorkspaceRoot, 'treecipe', 'GeneratedRecipes'))
                    .map(run => run.runFolderName);

                expect(actualRunFolderNames).toEqual(['recipe-2026-01-01T00-00-00', 'recipe-fakerjs-2026-01-01T00-00-00']);

            });

            it('given a recipe file written directly in the run folder, locates its objects too', () => {

                fs.writeFileSync(path.join(runFolderPath, 'recipe.yml'), '- object: Account\n  fields:\n    Industry: x\n');
                writeObjectsWrapper(JSON.stringify({ ObjectToObjectInfoMap: { Account: { Fields: [{ fieldName: 'Industry' }] } } }));

                const [accountObject] = RecipeCockpitModelBuild.buildRecipeViewModel(temporaryWorkspaceRoot).objects;

                expect(accountObject.recipeFilePath).toBe(path.join(runFolderPath, 'recipe.yml'));
                expect(accountObject.fields[0].lineNumber).toBe(3);

            });

            // ONE UNREADABLE FILE COSTS THAT FILE'S SOURCE LINKS AND A NOTICE, NOT THE PANEL
            it('given a recipe file that cannot be read, lists its objects with a notice and nothing to open', () => {

                const recipeFilePath = path.join(runFolderPath, 'recipe.yml');
                fs.writeFileSync(recipeFilePath, '- object: Account\n');
                writeObjectsWrapper(JSON.stringify({ ObjectToObjectInfoMap: { Account: { Fields: [] } } }));

                // NOT AN Error, SO THE NOTICE HAS TO SAY WHAT IT WAS WITHOUT A .message TO READ
                const nonErrorThrowable: unknown = 'EACCES';
                const readFileSync = fs.readFileSync;
                jest.spyOn(fs, 'readFileSync').mockImplementation(((filePath: fs.PathOrFileDescriptor, options?: any) => {
                    if ( filePath === recipeFilePath ) {
                        throw nonErrorThrowable;
                    }
                    return readFileSync(filePath, options);
                }) as typeof fs.readFileSync);

                const actualRecipe = RecipeCockpitModelBuild.buildRecipeViewModel(temporaryWorkspaceRoot);

                expect(actualRecipe.objects[0].recipeFilePath).toBe('');
                expect(actualRecipe.notices).toEqual([
                    'The recipe file "recipe.yml" could not be read (EACCES), so its objects and fields cannot be opened from here.',
                    RECIPE_COCKPIT_TREE_DATA_MISSING_NOTICE
                ]);

            });

            /*
                Every recipe path the model carries is something the host can be asked to open, so
                one that resolves outside the workspace is not offered: the object is listed, with
                nothing to open. The treecipe folder itself is the link here, because a symlinked
                FILE or subfolder is already skipped by the Dirent checks and would not reach the
                containment check at all.
            */
            it('given a treecipe folder that links outside the workspace, lists the objects without a file to open', () => {

                const outsideDirectoryPath = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'recipeCockpitOutside-')));
                const linkedWorkspaceRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'recipeCockpitLinked-')));

                try {

                    const outsideRunFolderPath = path.join(outsideDirectoryPath, 'GeneratedRecipes', 'recipe-2026-01-01T00-00-00');
                    fs.mkdirSync(path.join(outsideRunFolderPath, 'Account-ONLY'), { recursive: true });
                    fs.writeFileSync(path.join(outsideRunFolderPath, 'Account-ONLY', 'recipe--Account-ONLY.yml'), '- object: Account\n  fields:\n    Industry: x\n');
                    fs.writeFileSync(
                        path.join(outsideRunFolderPath, 'treecipeObjectsWrapper-2026-01-01T00-00-00.json'),
                        JSON.stringify({ ObjectToObjectInfoMap: { Account: { Fields: [{ fieldName: 'Industry' }] } } })
                    );
                    fs.symlinkSync(outsideDirectoryPath, path.join(linkedWorkspaceRoot, 'treecipe'));

                    const actualRecipe = RecipeCockpitModelBuild.buildRecipeViewModel(linkedWorkspaceRoot);

                    expect(actualRecipe.objects.map(objectViewModel => objectViewModel.objectApiName)).toEqual(['Account']);
                    expect(actualRecipe.objects[0].recipeFilePath).toBe('');
                    expect(RecipeCockpitDrawnModel.collectOpenableSourceKeys(actualRecipe)).toEqual([]);

                } finally {
                    fs.rmSync(linkedWorkspaceRoot, { recursive: true, force: true });
                    fs.rmSync(outsideDirectoryPath, { recursive: true, force: true });
                }

            });

        });

    });

    describe('parseRecipeSource', () => {

        it('locates each object header and each field line, and collects a field\'s continuation lines', () => {

            const actualEntries = RecipeCockpitModelBuild.parseRecipeSource(fs.readFileSync(LATEST_RECIPE_FILE_PATH, 'utf-8'));

            expect(Array.from(actualEntries.keys())).toEqual(['Account', 'Contact']);

            const accountEntry = actualEntries.get('Account');
            expect(accountEntry.lineNumber).toBe(7);
            expect(Array.from(accountEntry.fieldEntries.keys())).toEqual(['Name', 'Industry', 'Industry_Group__c', 'Number_of_Contacts__c']);
            expect(accountEntry.fieldEntries.get('Industry_Group__c').valueText).toBe("if:\n    - choice:\n        when: ${{ Industry == 'Agriculture' }}\n        pick: Ag Co-op");

            // nickname AND count SIT AT TWO SPACES, OUTSIDE THE FIELDS BLOCK
            expect(accountEntry.fieldEntries.has('nickname')).toBe(false);

        });

        // A COMMENT AT COLUMN ZERO BETWEEN TWO OBJECTS IS NOT PART OF THE FIELD ABOVE IT
        it('ends an object at a column-zero line that is not an object header', () => {

            const recipeContent = [
                '- object: Account',
                '  fields:',
                '    Industry: x',
                '# Level 1 - Contact',
                '    Stray: y'
            ].join('\n');

            const accountEntry = RecipeCockpitModelBuild.parseRecipeSource(recipeContent).get('Account');

            expect(Array.from(accountEntry.fieldEntries.keys())).toEqual(['Industry']);
            expect(accountEntry.fieldEntries.get('Industry').valueText).toBe('x');

        });

        // A COMMENT IS NOT YAML STRUCTURE: READING ONE AS THE END OF THE BLOCK HID EVERY FIELD WRITTEN AFTER IT
        it('ends the field above a comment at field depth or shallower, and keeps reading the fields block', () => {

            const recipeContent = [
                '- object: Account',
                '  fields:',
                '    Industry: x',
                '    ### TODO -- RECIPE COCKPIT -- FIELD COMMENTED OUT -- Rating -- 1 line -- removed',
                '    # Rating: y',
                '  # a note of the reader\'s own',
                '    Phone: |',
                '        ${{ z }}',
                '    # a trailing note',
                '        stray deeper line'
            ].join('\n');

            const accountEntry = RecipeCockpitModelBuild.parseRecipeSource(recipeContent).get('Account');

            expect(Array.from(accountEntry.fieldEntries.keys())).toEqual(['Industry', 'Phone']);
            expect(accountEntry.fieldEntries.get('Industry').valueText).toBe('x');
            expect(accountEntry.fieldEntries.get('Phone')).toEqual({ lineNumber: 7, valueText: '${{ z }}' });

        });

        it('keeps the first occurrence of an object and of a field, and reads CRLF files', () => {

            const recipeContent = [
                '- object: Account',
                '  fields:',
                '    Industry: first',
                '    Industry: second',
                '        continuation of the ignored duplicate',
                '- object: Account',
                '  fields:',
                '    Rating: ignored'
            ].join('\r\n');

            const actualEntries = RecipeCockpitModelBuild.parseRecipeSource(recipeContent);
            const accountEntry = actualEntries.get('Account');

            expect(accountEntry.lineNumber).toBe(1);
            expect(accountEntry.fieldEntries.get('Industry')).toEqual({ lineNumber: 3, valueText: 'first' });
            expect(accountEntry.fieldEntries.has('Rating')).toBe(false);

        });

    });

    describe('an object written twice, told apart by nickname (#188)', () => {

        const selfLookupRecipeText = fs.readFileSync(path.join(__dirname, 'mocks', 'recipeWriter', 'recipe-fakerjs-selfLookup--RelationshipTree_1.yml'), 'utf-8');
        const selfLookupLines = selfLookupRecipeText.split('\n');
        const recipeFilePath = path.join('run', 'Account-thru-Contact', 'recipe.yml');

        const buildField = (fieldApiName: string) => ({
            fieldApiName: fieldApiName, fieldLabel: '', fieldType: 'Text', fieldTypeWithSize: 'Text', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false
        });
        const buildObject = (objectApiName: string, fieldApiNames: string[]) => ({
            objectApiName: objectApiName, recipeFilePath: '', fields: fieldApiNames.map(buildField)
        });
        const attachSelfLookupRecipe = () => RecipeCockpitModelBuild.attachRecipeSources(
            [buildObject('Account', ['Name', 'ParentId']), buildObject('Contact', ['Name', 'AccountId'])],
            [{ filePath: recipeFilePath, objectEntries: RecipeCockpitModelBuild.parseRecipeSource(selfLookupRecipeText) }]
        );

        it('the reader keeps the first occurrence under the api name and the nested one as an iteration, with its own lines', () => {

            const objectEntries = RecipeCockpitModelBuild.parseRecipeSource(selfLookupRecipeText);
            const accountEntry = objectEntries.get('Account');

            expect(Array.from(objectEntries.keys())).toEqual(['Account', 'Contact']);
            expect(accountEntry.nickname).toBe('Account_NickName');
            expect(selfLookupLines[accountEntry.fieldEntries.get('ParentId').lineNumber - 1]).toBe('    ParentId: ### TODO -- REFERENCE ID REQUIRED -- Account');
            expect(accountEntry.iterations).toHaveLength(1);

            const [iteration] = accountEntry.iterations;
            expect([iteration.nickname, iteration.parentObjectApiName, iteration.parentNickname]).toEqual(['Account_child_NickName', 'Account', 'Account_NickName']);
            expect(selfLookupLines[iteration.lineNumber - 1]).toBe('    - object: Account');
            expect(selfLookupLines[iteration.lineNumber]).toBe('      nickname: Account_child_NickName');
            expect(selfLookupLines[iteration.fieldEntries.get('ParentId').lineNumber - 1]).toBe('        ParentId: Account_NickName');
            expect(iteration.fieldEntries.get('ParentId').valueText).toBe('Account_NickName');
            expect(objectEntries.get('Contact').iterations).toBeUndefined();

        });

        it.each([
            ['the occurrences share a nickname', (recipeText: string) => recipeText.replace('nickname: Account_child_NickName', 'nickname: Account_NickName')],
            ['the later occurrence has no nickname', (recipeText: string) => recipeText.replace('      nickname: Account_child_NickName\n', '')],
            ['the first occurrence has no nickname', (recipeText: string) => recipeText.replace('  nickname: Account_NickName\n', '')]
        ])('given %s, the reader cannot tell them apart and the first occurrence wins, as before', (_caseName, editRecipe) => {

            const accountEntry = RecipeCockpitModelBuild.parseRecipeSource(editRecipe(selfLookupRecipeText)).get('Account');

            expect(accountEntry.iterations).toBeUndefined();
            expect(selfLookupLines[accountEntry.lineNumber - 1]).toBe('- object: Account');

        });

        it('a nested occurrence whose parent has no nickname is kept, without naming one', () => {

            const recipeText = [
                '- object: Account',
                '  nickname: Account_NickName',
                '  fields:',
                '    Name: x',
                '- object: Holder__c',
                '  fields:',
                '    Name: x',
                '  friends:',
                '    - object: Account',
                '      nickname: Account_Held_NickName',
                '      fields:',
                '        Name: y'
            ].join('\n');

            const [iteration] = RecipeCockpitModelBuild.parseRecipeSource(recipeText).get('Account').iterations;

            expect(iteration).toEqual({ nickname: 'Account_Held_NickName', lineNumber: 9, parentObjectApiName: 'Holder__c', fieldEntries: new Map([['Name', { lineNumber: 12, valueText: 'y' }]]) });

        });

        it('an object written three times at the top level by hand keeps two iterations, naming no parent, in file order', () => {

            const recipeText = ['First', 'Second', 'Third'].map(label => [
                '- object: Account',
                `  nickname: Account_${label}_NickName`,
                '  fields:',
                `    Name: ${label}`
            ].join('\n')).join('\n');

            const [accountObject] = RecipeCockpitModelBuild.attachRecipeSources([buildObject('Account', ['Name'])], [{ filePath: recipeFilePath, objectEntries: RecipeCockpitModelBuild.parseRecipeSource(recipeText) }]);

            expect(accountObject.nickname).toBe('Account_First_NickName');
            expect(accountObject.iterations).toEqual([
                { nickname: 'Account_Second_NickName', lineNumber: 5, fields: [{ fieldApiName: 'Name', lineNumber: 8, recipeValue: 'Second' }] },
                { nickname: 'Account_Third_NickName', lineNumber: 9, fields: [{ fieldApiName: 'Name', lineNumber: 12, recipeValue: 'Third' }] }
            ]);

        });

        it('the object view model carries its nickname and each iteration\'s lines and values; an object written once carries neither', () => {

            const [accountObject, contactObject] = attachSelfLookupRecipe();

            // indexOf THE LINE AFTER A LINE IS THAT LINE'S 1-BASED NUMBER
            expect(accountObject.nickname).toBe('Account_NickName');
            expect(accountObject.iterations).toEqual([{
                nickname: 'Account_child_NickName',
                lineNumber: selfLookupLines.indexOf('      nickname: Account_child_NickName'),
                // ITS OWN "count:", WHICH ITS COUNT BOX SETS (#467)
                recordCount: 1,
                parentObjectApiName: 'Account',
                parentNickname: 'Account_NickName',
                fields: [
                    { fieldApiName: 'Name', lineNumber: selfLookupLines.indexOf('        ParentId: Account_NickName'), recipeValue: '${{ faker.company.name() }}' },
                    { fieldApiName: 'ParentId', lineNumber: selfLookupLines.indexOf('        ParentId: Account_NickName') + 1, recipeValue: 'Account_NickName' }
                ]
            }]);
            expect(contactObject).not.toHaveProperty('nickname');
            expect(contactObject).not.toHaveProperty('iterations');

        });

        it('a card lists each iteration right under the occurrence holding it, one level deeper, and counts the object\'s fields once', () => {

            const objects = attachSelfLookupRecipe();
            const parentLookupsByObjectApiName = new Map([
                ['Account', [{ fieldApiName: 'ParentId', parentObjectApiName: 'Account' }]],
                ['Contact', [{ fieldApiName: 'AccountId', parentObjectApiName: 'Account' }]]
            ]);

            const treeBuild = RecipeCockpitModelBuild.buildRecipeTreeViewModels(
                { recipeTrees: [{ objectApiNames: ['Account', 'Contact'] }], parentLookupsByObjectApiName: parentLookupsByObjectApiName }, objects, [], 'run'
            );

            expect(treeBuild.trees[0].objects).toEqual([
                { objectApiName: 'Account', parentLookups: [{ fieldApiName: 'ParentId', parentObjectApiName: 'Account' }] },
                { objectApiName: 'Account', parentLookups: [{ fieldApiName: 'ParentId', parentObjectApiName: 'Account' }], iterationNickname: 'Account_child_NickName', nestingDepth: 1 },
                { objectApiName: 'Contact', parentLookups: [{ fieldApiName: 'AccountId', parentObjectApiName: 'Account' }] }
            ]);
            expect(treeBuild.trees[0].fieldCount).toBe(4);

            const fallbackBuild = RecipeCockpitModelBuild.buildRecipeTreeViewModels(
                { recipeTrees: [], parentLookupsByObjectApiName: new Map() }, objects, [{ filePath: recipeFilePath, objectEntries: RecipeCockpitModelBuild.parseRecipeSource(selfLookupRecipeText) }], 'run'
            );
            expect(fallbackBuild.trees[0].objects.map(treeObject => [treeObject.objectApiName, treeObject.iterationNickname])).toEqual([
                ['Account', undefined], ['Account', 'Account_child_NickName'], ['Contact', undefined]
            ]);

        });

        it('the open allow-list names every iteration line, and the router opens one', () => {

            const objects = attachSelfLookupRecipe();
            const iteration = objects[0].iterations[0];
            const recipe = { runs: [], selectedRunFolderName: '', objects: objects, trees: [], notices: [], emptyStateMessage: '' };
            const openableSourceKeys = RecipeCockpitDrawnModel.collectOpenableSourceKeys(recipe);

            expect(openableSourceKeys).toEqual(expect.arrayContaining([
                RecipeCockpitDrawnModel.buildOpenSourceKey(recipeFilePath, iteration.lineNumber),
                ...iteration.fields.map(iterationField => RecipeCockpitDrawnModel.buildOpenSourceKey(recipeFilePath, iterationField.lineNumber))
            ]));

            const panelState = RecipeCockpitService.buildInitialPanelState('/workspace');
            panelState.openableSourceKeys = new Set(openableSourceKeys);
            expect(RecipeCockpitService.routePanelMessage({ command: 'openSource', filePath: recipeFilePath, lineNumber: iteration.fields[1].lineNumber }, panelState))
                .toEqual({ kind: 'openSource', filePath: recipeFilePath, lineNumber: iteration.fields[1].lineNumber });

        });

    });

    describe('buildDisplayExpression', () => {

        it.each([
            ['a single line', ['${{ x }}'], '${{ x }}'],
            ['a literal block scalar', ['|', '        ${{ x }}'], '${{ x }}'],
            ['a folded block scalar with a chomping indicator', [' >-', '   a', '', '   b'], 'a\nb'],
            ['nothing at all', [''], ''],
            // THE RELATIVE INDENTATION IS WHICH "pick" BELONGS TO WHICH "when"
            ['a nested block', ['', '        if:', '            - choice:', '                pick: a'], 'if:\n    - choice:\n        pick: a'],
            ['a value longer than the engine\'s argument limit', ['|', ...Array.from({ length: 200000 }, () => '    x')], Array.from({ length: 200000 }, () => 'x').join('\n')],
            ['a leading value with continuation lines', [' ### TODO: pick one', '                    Account.Retail', '                    Account.Bank'], '### TODO: pick one\nAccount.Retail\nAccount.Bank']
        ])('given %s, keeps only the structure a reader needs', (unusedDescription, expressionLines, expectedExpression) => {

            expect(RecipeCockpitModelBuild.buildDisplayExpression(expressionLines)).toBe(expectedExpression);

        });

    });

    describe('collectOpenableSourceKeys', () => {

        it('names every object and field line the model offers to open, and nothing it does not', () => {

            const recipe = RecipeCockpitModelBuild.buildRecipeViewModel(MOCK_WORKSPACE_ROOT);

            const actualKeys = RecipeCockpitDrawnModel.collectOpenableSourceKeys(recipe);

            expect(actualKeys).toContain(RecipeCockpitDrawnModel.buildOpenSourceKey(LATEST_RECIPE_FILE_PATH, 7));
            expect(actualKeys).toContain(RecipeCockpitDrawnModel.buildOpenSourceKey(LATEST_RECIPE_FILE_PATH, 11));
            // Account (1 + 4 LOCATED FIELDS) AND Contact (1 + 2) -- Legacy_Code__c HAS NO LINE
            expect(actualKeys).toHaveLength(8);

        });

    });

    describe('routePanelMessage', () => {

        let panelState: IRecipeCockpitPanelState;

        beforeEach(() => {
            panelState = RecipeCockpitService.buildInitialPanelState(MOCK_WORKSPACE_ROOT);
        });

        const withRenderedRecipe = () => {
            panelState.recipeDataMessage = { command: 'recipeData', recipe: buildRecipeViewModel(), renderSequence: 7 };
            panelState.openableSourceKeys = new Set([RecipeCockpitDrawnModel.buildOpenSourceKey('/workspace/recipe.yml', 12)]);
            panelState.selectableRunFolderNames = new Set([LATEST_RUN_FOLDER_NAME]);
        };

        describe('ready', () => {

            it('given nothing loaded yet, replays the phase the load is in', () => {

                panelState.loadPhaseMessage = { command: 'loadPhase', message: RECIPE_COCKPIT_LOAD_STEPS.findingRuns, loadKind: 'open' };

                expect(RecipeCockpitService.routePanelMessage({ command: 'ready' }, panelState)).toEqual({
                    kind: 'replay',
                    hostMessages: [{ command: 'loadPhase', message: RECIPE_COCKPIT_LOAD_STEPS.findingRuns, loadKind: 'open' }]
                });

            });

            it('given a rendered model, replays the model', () => {

                withRenderedRecipe();

                expect(RecipeCockpitService.routePanelMessage({ command: 'ready' }, panelState)).toEqual({
                    kind: 'replay',
                    hostMessages: [panelState.recipeDataMessage]
                });

            });

            // THE STRUCTURE STAYS WORTH SHOWING, AND THE READER STILL HAS TO BE TOLD THE LOAD BEHIND IT DIED
            it('given a model and then a failed load, replays both, the failure last', () => {

                withRenderedRecipe();
                panelState.loadFailedMessage = { command: 'loadFailed', message: 'it broke' };

                expect(RecipeCockpitService.routePanelMessage({ command: 'ready' }, panelState)).toEqual({
                    kind: 'replay',
                    hostMessages: [panelState.recipeDataMessage, panelState.loadFailedMessage]
                });

            });

        });

        describe('rendered', () => {

            it('given the model that was sent, activates the actions it offers', () => {

                withRenderedRecipe();

                expect(RecipeCockpitService.routePanelMessage({ command: 'rendered', renderSequence: 7 }, panelState)).toEqual({ kind: 'activateActions' });

            });

            /*
                A replayed model's ack can land after a newer load has posted. Promoting the newer
                model's targets on it would honour rows that are not on screen yet, and refuse the
                ones that are.
            */
            it.each([
                ['an earlier model', 6],
                ['no model at all', undefined]
            ])('given the acknowledgement of %s, activates nothing', (unusedDescription, renderSequence) => {

                withRenderedRecipe();

                expect(RecipeCockpitService.routePanelMessage({ command: 'rendered', renderSequence }, panelState)).toBeUndefined();

            });

            it('given no model was ever sent, is ignored', () => {

                expect(RecipeCockpitService.routePanelMessage({ command: 'rendered' }, panelState)).toBeUndefined();

            });

        });

        describe('renderFailed', () => {

            it('given a failure to draw, reports it and invalidates the panel', () => {

                withRenderedRecipe();

                expect(RecipeCockpitService.routePanelMessage(
                    { command: 'renderFailed', phase: 'render', message: 'boom', stack: 'at renderPanel' },
                    panelState
                )).toEqual({ kind: 'reportRenderFailure', failureDescription: 'boom', failureStack: 'at renderPanel', invalidatesPanel: true });

            });

            // A HANDLER THAT THREW ON A KEYSTROKE LEAVES THE ROWS ON SCREEN AND READABLE
            it('given a runtime throw after a successful draw, reports it without invalidating the panel', () => {

                withRenderedRecipe();

                const actualAction = RecipeCockpitService.routePanelMessage({ command: 'renderFailed', phase: 'runtime', message: 'boom' }, panelState);

                expect(actualAction).toMatchObject({ kind: 'reportRenderFailure', invalidatesPanel: false, failureStack: '' });

            });

            it('given a failure with no description, reports it as an unknown error', () => {

                withRenderedRecipe();

                expect(RecipeCockpitService.routePanelMessage({ command: 'renderFailed', message: { not: 'a string' } }, panelState))
                    .toMatchObject({ kind: 'reportRenderFailure', failureDescription: 'unknown error' });

            });

            it('given a failure already reported, is not reported again', () => {

                withRenderedRecipe();
                panelState.reportedFailureDescriptions.add('boom');

                expect(RecipeCockpitService.routePanelMessage({ command: 'renderFailed', message: 'boom' }, panelState)).toBeUndefined();

            });

            it('given no model was ever sent, is ignored', () => {

                expect(RecipeCockpitService.routePanelMessage({ command: 'renderFailed', message: 'boom' }, panelState)).toBeUndefined();

            });

        });

        describe('openSource', () => {

            it('given a file and line the rendered model named, opens it', () => {

                withRenderedRecipe();

                expect(RecipeCockpitService.routePanelMessage(
                    { command: 'openSource', filePath: '/workspace/recipe.yml', lineNumber: 12 },
                    panelState
                )).toEqual({ kind: 'openSource', filePath: '/workspace/recipe.yml', lineNumber: 12 });

            });

            /*
                The allow-list is MATCHED, never used to validate a path. A file the model named at a
                line it did not, a file it never named, and a value of the wrong type are all refused
                the same way.
            */
            it.each([
                ['a line the model did not name', { filePath: '/workspace/recipe.yml', lineNumber: 13 }],
                ['a file the model did not name', { filePath: '/etc/passwd', lineNumber: 12 }],
                ['a line number posted as a string', { filePath: '/workspace/recipe.yml', lineNumber: '12' }],
                ['a fractional line number', { filePath: '/workspace/recipe.yml', lineNumber: 12.5 }],
                ['a file path that is not a string', { filePath: ['/workspace/recipe.yml'], lineNumber: 12 }]
            ])('given %s, opens nothing', (unusedDescription, openSourcePayload) => {

                withRenderedRecipe();

                expect(RecipeCockpitService.routePanelMessage({ command: 'openSource', ...openSourcePayload }, panelState)).toBeUndefined();

            });

            it('given the panel has not confirmed drawing anything, opens nothing', () => {

                panelState.pendingOpenableSourceKeys = new Set([RecipeCockpitDrawnModel.buildOpenSourceKey('/workspace/recipe.yml', 12)]);

                expect(RecipeCockpitService.routePanelMessage(
                    { command: 'openSource', filePath: '/workspace/recipe.yml', lineNumber: 12 },
                    panelState
                )).toBeUndefined();

            });

        });

        describe('selectRun', () => {

            it('given a run the rendered selector offered, loads it', () => {

                withRenderedRecipe();

                expect(RecipeCockpitService.routePanelMessage({ command: 'selectRun', runFolderName: LATEST_RUN_FOLDER_NAME }, panelState))
                    .toEqual({ kind: 'selectRun', runFolderName: LATEST_RUN_FOLDER_NAME });

            });

            it.each([
                ['a run the selector did not offer', '../../elsewhere'],
                ['a run name that is not a string', 42]
            ])('given %s, loads nothing', (unusedDescription, runFolderName) => {

                withRenderedRecipe();

                expect(RecipeCockpitService.routePanelMessage({ command: 'selectRun', runFolderName }, panelState)).toBeUndefined();

            });

        });

        it.each([
            ['an unrecognized command', { command: 'traverseRecipe' }],
            ['a message with no command at all', {}],
            ['nothing at all', undefined]
        ])('given %s, answers with nothing', (unusedDescription, panelMessage) => {

            expect(RecipeCockpitService.routePanelMessage(panelMessage, panelState)).toBeUndefined();

        });

    });

    describe('formatFieldTypeWithSize', () => {

        it.each([
            ['Text', { length: 50 }, 'Text(50)'],
            ['Number', { precision: 16, scale: 2 }, 'Number(16,2)'],
            ['Currency', { precision: 18, scale: 2 }, 'Currency(18,2)'],
            ['Percent', { precision: 5, scale: 2 }, 'Percent(5,2)'],
            ['Number', { precision: 18 }, 'Number(18,0)'],
            ['Number', { precision: 18, scale: 0 }, 'Number(18,0)'],
            ['Checkbox', {}, 'Checkbox'],
            ['LongTextArea', { length: 32768 }, 'LongTextArea(32768)'],
            ['', { length: 50 }, '']
        ])('formats %s with %j as %s', (fieldType, fieldSize, expectedTypeWithSize) => {

            expect(RecipeCockpitModelBuild.formatFieldTypeWithSize(fieldType, fieldSize)).toBe(expectedTypeWithSize);

        });

    });

    describe('relationship trees', () => {

        const loadTreeRun = (runFolderName = TREE_RUN_FOLDER_NAME) => RecipeCockpitModelBuild.buildRecipeViewModel(TREE_WORKSPACE_ROOT, runFolderName);

        it('builds one card per RecipeFiles entry, in RecipeFiles order, keyed and subtitled by the folder the tree was written to', () => {

            const treeRecipe = loadTreeRun();

            expect(treeRecipe.trees.map(tree => [tree.treeKey, tree.title, tree.folderName])).toEqual([
                ['Account-thru-OtherChildObject__c', 'Account-thru-OtherChildObject__c', 'Account-thru-OtherChildObject__c'],
                ['Lead-ONLY', 'Lead-ONLY', 'Lead-ONLY']
            ]);
            expect(treeRecipe.notices).toEqual([]);

        });

        it('lists a tree\'s objects in insert order, leaving out a lookup target with no recipe of its own', () => {

            const [firstTree, secondTree] = loadTreeRun().trees;

            expect(firstTree.objects.map(treeObject => treeObject.objectApiName)).toEqual(['Account', 'Contact', 'OtherChildObject__c']);
            expect(secondTree.objects.map(treeObject => treeObject.objectApiName)).toEqual(['Lead']);
            expect(firstTree.fieldCount).toBe(13);
            expect(secondTree.fieldCount).toBe(2);

        });

        it('carries each object\'s lookups to a parent in the same tree, a self-lookup included', () => {

            const [firstTree, secondTree] = loadTreeRun().trees;
            const parentLookupsOf = (objectApiName: string) => firstTree.objects.find(treeObject => treeObject.objectApiName === objectApiName).parentLookups;

            expect(parentLookupsOf('Account')).toEqual([
                { fieldApiName: 'ParentId', parentObjectApiName: 'Account' },
                { fieldApiName: 'OwnerId', parentObjectApiName: 'User' }
            ]);
            expect(parentLookupsOf('Contact')).toEqual([{ fieldApiName: 'AccountId', parentObjectApiName: 'Account' }]);
            expect(parentLookupsOf('OtherChildObject__c')).toEqual([{ fieldApiName: 'Contact__c', parentObjectApiName: 'Contact' }]);
            expect(secondTree.objects[0].parentLookups).toEqual([]);

        });

        it('carries each field\'s type with its size, and the bare type where the wrapper records none', () => {

            const treeRecipe = loadTreeRun();
            const typeOf = (objectApiName: string, fieldApiName: string) => treeRecipe.objects
                .find(objectViewModel => objectViewModel.objectApiName === objectApiName).fields
                .find(fieldViewModel => fieldViewModel.fieldApiName === fieldApiName);

            expect(typeOf('Account', 'Legacy_Code__c').fieldTypeWithSize).toBe('Text(50)');
            expect(typeOf('Account', 'Annual_Budget__c').fieldTypeWithSize).toBe('Currency(18,2)');
            expect(typeOf('OtherChildObject__c', 'Score__c').fieldTypeWithSize).toBe('Number(18,0)');
            expect(typeOf('OtherChildObject__c', 'Ratio__c').fieldTypeWithSize).toBe('Percent(5,2)');
            expect(typeOf('Account', 'OwnerId').fieldTypeWithSize).toBe('Lookup');
            // THE CLASSIC LIST AND THE DIFF STILL READ THE BARE TYPE
            expect(typeOf('Account', 'Legacy_Code__c').fieldType).toBe('Text');

        });

        it('keeps a picklist\'s active values beside the model, grouped per record type, and marks only picklist rows', () => {

            const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
            const loadedRecipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, TREE_RUN_FOLDER_NAME);
            const [accountObject] = loadedRecipe.recipeViewModel.objects;
            const fieldOf = (fieldApiName: string) => accountObject.fields.find(fieldViewModel => fieldViewModel.fieldApiName === fieldApiName);
            const displayValuesOf = (fieldApiName: string) => loadedRecipe.picklistDisplayValuesByObjectApiName.get('Account')?.get(fieldApiName);

            expect(displayValuesOf('Rating__c')).toEqual({
                picklistValues: ['Hot', 'Warm', 'Cold'],
                recordTypePicklistValues: [
                    { recordTypeDeveloperName: 'Business', picklistValues: ['Hot', 'Warm'] },
                    { recordTypeDeveloperName: 'Partner', picklistValues: ['Cold'] }
                ]
            });
            expect(displayValuesOf('Regions__c')).toEqual({ picklistValues: [], recordTypePicklistValues: [] });
            expect(fieldOf('Sub_Rating__c').controllingField).toBe('Rating__c');
            expect(['Rating__c', 'Sub_Rating__c', 'Regions__c', 'Legacy_Code__c'].map(fieldApiName => !!fieldOf(fieldApiName).isPicklist)).toEqual([true, true, true, false]);
            expect(RecipeCockpitDrawnModel.collectLoadablePicklistKeys(loadedRecipe.recipeViewModel)).toEqual([
                'Account\nRating__c', 'Account\nSub_Rating__c', 'Account\nRegions__c', 'Lead\nStatus'
            ]);

        });

        describe('loadPicklistValues, routed', () => {

            const buildPicklistPanelState = (): IRecipeCockpitPanelState => {
                const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
                const loadedRecipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, TREE_RUN_FOLDER_NAME);
                const panelState = RecipeCockpitService.buildInitialPanelState(TREE_WORKSPACE_ROOT);
                panelState.recipeDataMessage = { command: 'recipeData', recipe: loadedRecipe.recipeViewModel, renderSequence: 3 };
                panelState.picklistDisplayValuesByObjectApiName = loadedRecipe.picklistDisplayValuesByObjectApiName;
                panelState.pendingLoadablePicklistKeys = new Set(RecipeCockpitDrawnModel.collectLoadablePicklistKeys(loadedRecipe.recipeViewModel));
                return panelState;
            };

            const activate = (panelState: IRecipeCockpitPanelState) => {
                panelState.loadablePicklistKeys = panelState.pendingLoadablePicklistKeys;
                return panelState;
            };

            it('answers with one row\'s values, tagged with the model they belong to, once that model is confirmed drawn', () => {

                const panelState = buildPicklistPanelState();
                const loadMessage = { command: 'loadPicklistValues', objectApiName: 'Account', fieldApiName: 'Rating__c' };

                // PENDING IS NOT ENOUGH: A POSTED MODEL IS NOT A DRAWN ONE
                expect(RecipeCockpitService.routePanelMessage(loadMessage, panelState)).toBeUndefined();

                expect(RecipeCockpitService.routePanelMessage({ command: 'rendered', renderSequence: 3 }, panelState)).toEqual({ kind: 'activateActions' });
                activate(panelState);

                expect(RecipeCockpitService.routePanelMessage(loadMessage, panelState)).toEqual({
                    kind: 'postPicklistValues',
                    hostMessage: {
                        command: 'picklistValues',
                        objectApiName: 'Account',
                        fieldApiName: 'Rating__c',
                        picklistValues: ['Hot', 'Warm', 'Cold'],
                        recordTypePicklistValues: [
                            { recordTypeDeveloperName: 'Business', picklistValues: ['Hot', 'Warm'] },
                            { recordTypeDeveloperName: 'Partner', picklistValues: ['Cold'] }
                        ],
                        renderSequence: 3
                    }
                });

            });

            it.each([
                ['a row that is not a picklist', { objectApiName: 'Account', fieldApiName: 'Legacy_Code__c' }],
                ['an object the model does not name', { objectApiName: 'Opportunity', fieldApiName: 'StageName' }],
                ['a non-string object name', { objectApiName: ['Account'], fieldApiName: 'Rating__c' }],
                ['a missing field name', { objectApiName: 'Account' }],
                ['a key smuggled across the separator', { objectApiName: 'Account\nRating__c', fieldApiName: '' }]
            ])('answers nothing for %s', (unusedDescription, payload) => {

                const panelState = activate(buildPicklistPanelState());

                expect(RecipeCockpitService.routePanelMessage({ command: 'loadPicklistValues', ...payload }, panelState)).toBeUndefined();

            });

            it('answers an allow-listed row the host holds no values for with an empty list rather than nothing', () => {

                const panelState = activate(buildPicklistPanelState());
                panelState.picklistDisplayValuesByObjectApiName = new Map();

                const panelAction = RecipeCockpitService.routePanelMessage({ command: 'loadPicklistValues', objectApiName: 'Lead', fieldApiName: 'Status' }, panelState);

                expect(panelAction).toEqual({ kind: 'postPicklistValues', hostMessage: expect.objectContaining({ picklistValues: [], recordTypePicklistValues: [] }) });

            });

            it('answers nothing when no model has been posted', () => {

                const panelState = RecipeCockpitService.buildInitialPanelState(TREE_WORKSPACE_ROOT);
                panelState.loadablePicklistKeys = new Set(['Account\nRating__c']);

                expect(RecipeCockpitService.routePanelMessage({ command: 'loadPicklistValues', objectApiName: 'Account', fieldApiName: 'Rating__c' }, panelState)).toBeUndefined();

            });

        });

        it('given a run from before field sizes were recorded, draws the bare type and still builds', () => {

            const legacyRecipe = loadTreeRun(LEGACY_TREE_RUN_FOLDER_NAME);
            const legacyCodeField = legacyRecipe.objects[0].fields.find(fieldViewModel => fieldViewModel.fieldApiName === 'Legacy_Code__c');

            expect(legacyCodeField.fieldTypeWithSize).toBe('Text');

        });

        it('given a wrapper with no RecipeFiles, falls back to one card per recipe file, objects in file order, no lookups, and says why', () => {

            const legacyRecipe = loadTreeRun(LEGACY_TREE_RUN_FOLDER_NAME);

            expect(legacyRecipe.trees.map(tree => [tree.treeKey, tree.title, tree.folderName])).toEqual([
                ['Account-thru-Contact', 'Account-thru-Contact', 'Account-thru-Contact'],
                ['Lead-ONLY', 'Lead-ONLY', 'Lead-ONLY']
            ]);
            expect(legacyRecipe.trees[0].objects).toEqual([
                { objectApiName: 'Account', parentLookups: [] },
                { objectApiName: 'Contact', parentLookups: [] }
            ]);
            expect(legacyRecipe.notices).toEqual([RECIPE_COCKPIT_TREE_DATA_MISSING_NOTICE]);

        });

        describe('buildRecipeTreeViewModels, tested pure', () => {

            const buildObject = (objectApiName: string, fieldCount = 1) => ({
                objectApiName: objectApiName,
                recipeFilePath: '',
                fields: Array.from({ length: fieldCount }, (unusedValue, fieldIndex) => ({
                    fieldApiName: `Field${fieldIndex}__c`, fieldLabel: '', fieldType: 'Text', fieldTypeWithSize: 'Text', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false
                }))
            });

            it('given an empty RecipeFiles list, falls back the same as a missing one', () => {

                const normalizedWrapper = RecipeCockpitModelBuild.normalizeObjectsWrapper({
                    ObjectToObjectInfoMap: { Lead: { Fields: [{ fieldName: 'Company' }] } },
                    RecipeFiles: []
                });
                const recipeSourceFile = { filePath: path.join('run', 'Lead-ONLY', 'recipe.yml'), objectEntries: new Map([['Lead', { lineNumber: 1, fieldEntries: new Map() }]]) };

                const treeBuild = RecipeCockpitModelBuild.buildRecipeTreeViewModels(normalizedWrapper, [buildObject('Lead')], [recipeSourceFile], 'run');

                expect(treeBuild.trees.map(tree => tree.folderName)).toEqual(['Lead-ONLY']);
                expect(treeBuild.notices).toEqual([RECIPE_COCKPIT_TREE_DATA_MISSING_NOTICE]);

            });

            it('given a nested faker-js recipe and no RecipeFiles, the card lists every object at every friends: depth in file order (#46)', () => {

                const nestedRecipeText = fs.readFileSync(path.join(__dirname, 'mocks', 'recipeWriter', 'recipe-fakerjs-nested--RelationshipTree_1.yml'), 'utf-8');
                const recipeSourceFile = { filePath: path.join('run', 'Account-thru-MasterDetailMadness__c', 'recipe.yml'), objectEntries: RecipeCockpitModelBuild.parseRecipeSource(nestedRecipeText) };
                const objectApiNamesInFileOrder = [...nestedRecipeText.matchAll(/^ *- object: (\S+)$/gm)].map(([, objectApiName]) => objectApiName);

                const treeBuild = RecipeCockpitModelBuild.buildRecipeTreeViewModels(
                    { recipeTrees: [], parentLookupsByObjectApiName: new Map() },
                    objectApiNamesInFileOrder.map(objectApiName => buildObject(objectApiName)),
                    [recipeSourceFile],
                    'run'
                );

                expect(objectApiNamesInFileOrder).toContain('MasterDetailMadness__c');
                expect(treeBuild.trees).toHaveLength(1);
                // AN OBJECT WRITTEN TWICE (Example_Everything__c's SELF-LOOKUP ITERATION, #188) IS LISTED AGAIN ONLY THROUGH ITS iterations, WHICH THESE BARE OBJECTS DO NOT CARRY
                expect(treeBuild.trees[0].objects.map(treeObject => treeObject.objectApiName)).toEqual([...new Set(objectApiNamesInFileOrder)]);

            });

            it('gives a nested object its recipe file, header line and field lines (#46)', () => {

                const nestedRecipeText = fs.readFileSync(path.join(__dirname, 'mocks', 'recipeWriter', 'recipe-fakerjs-nested--RelationshipTree_1.yml'), 'utf-8');
                const nestedLines = nestedRecipeText.split('\n');
                const recipeSourceFile = { filePath: path.join('run', 'tree', 'recipe.yml'), objectEntries: RecipeCockpitModelBuild.parseRecipeSource(nestedRecipeText) };

                const [masterDetailObject] = RecipeCockpitModelBuild.attachRecipeSources([{
                    ...buildObject('MasterDetailMadness__c'),
                    fields: [{ fieldApiName: 'LU_Contact__c', fieldLabel: '', fieldType: 'Lookup', fieldTypeWithSize: 'Lookup', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false }]
                }], [recipeSourceFile]);

                expect(masterDetailObject.recipeFilePath).toBe(recipeSourceFile.filePath);
                expect(nestedLines[masterDetailObject.lineNumber - 1]).toBe('        - object: MasterDetailMadness__c');
                expect(nestedLines[masterDetailObject.fields[0].lineNumber - 1]).toBe('            LU_Contact__c: Contact_NickName');
                expect(masterDetailObject.fields.filter(field => field.isOnlyInRecipeFile).map(field => field.fieldApiName)).toEqual(['MD_MegaMapMadness__c']);

            });

            it('given a recipe file written straight into the run folder, names its card by the file', () => {

                const recipeSourceFile = { filePath: path.join('run', 'recipe.yml'), objectEntries: new Map([['Lead', { lineNumber: 1, fieldEntries: new Map() }]]) };

                const treeBuild = RecipeCockpitModelBuild.buildRecipeTreeViewModels(
                    { recipeTrees: [], parentLookupsByObjectApiName: new Map() }, [buildObject('Lead')], [recipeSourceFile], 'run'
                );

                expect(treeBuild.trees[0].folderName).toBe('recipe.yml');

            });

            it('drops a lookup to a parent outside the tree, and gives an object no tree claimed a card of its own', () => {

                const treeBuild = RecipeCockpitModelBuild.buildRecipeTreeViewModels({
                    recipeTrees: [{ objectApiNames: ['Contact'] }],
                    parentLookupsByObjectApiName: new Map([['Contact', [{ fieldApiName: 'AccountId', parentObjectApiName: 'Account' }]]])
                }, [buildObject('Contact', 2), buildObject('Stray__c', 3)], [], 'run');

                expect(treeBuild.trees.map(tree => [tree.treeKey, tree.title, tree.objects.map(treeObject => treeObject.objectApiName), tree.fieldCount])).toEqual([
                    ['Contact-ONLY', 'Contact-ONLY', ['Contact'], 2],
                    ['', RECIPE_COCKPIT_UNGROUPED_TREE_TITLE, ['Stray__c'], 3]
                ]);
                expect(treeBuild.trees[0].objects[0].parentLookups).toEqual([]);

            });

            it('keeps two cards distinct when a hand-edited wrapper repeats a folder, and lists an object in its first tree only', () => {

                const treeBuild = RecipeCockpitModelBuild.buildRecipeTreeViewModels({
                    recipeTrees: [{ objectApiNames: ['Lead'] }, { objectApiNames: ['Lead'] }],
                    parentLookupsByObjectApiName: new Map()
                }, [buildObject('Lead')], [], 'run');

                expect(treeBuild.trees.map(tree => tree.treeKey)).toEqual(['Lead-ONLY', 'Lead-ONLY#2']);
                // #389: THE TITLE IS THE FOLDER, SO THE REPEAT IS NUMBERED OR THE DROPDOWN WOULD LIST TWO IDENTICAL OPTIONS
                expect(treeBuild.trees.map(tree => tree.title)).toEqual(['Lead-ONLY', 'Lead-ONLY (2)']);
                expect(treeBuild.trees.map(tree => tree.objects.length)).toEqual([1, 0]);

            });

            it('reads lookups and record type sections defensively, dropping whatever is not the expected type', () => {

                expect(RecipeCockpitModelBuild.readParentLookups({ parentObjectToFieldReferences: { Account: ['AccountId', 7, ''], User: 'OwnerId' } }))
                    .toEqual([{ fieldApiName: 'AccountId', parentObjectApiName: 'Account' }]);
                expect(RecipeCockpitModelBuild.readParentLookups(undefined)).toEqual([]);

                const [recordTypeSection] = RecipeCockpitModelBuild.readRecordTypePicklistSections({
                    Business: { PicklistFieldSectionsToPicklistDetail: { Rating__c: ['Hot', 3], Broken__c: 'Hot', constructor: ['Value'] } }
                });
                expect(recordTypeSection.recordTypeDeveloperName).toBe('Business');
                expect({ ...recordTypeSection.picklistValuesByFieldApiName }).toEqual({ Rating__c: ['Hot'], constructor: ['Value'] });
                expect(RecipeCockpitModelBuild.readRecordTypePicklistSections(['not', 'a', 'map'])).toEqual([]);
                expect(RecipeCockpitModelBuild.readRecordTypePicklistSections({ Bare: { DeveloperName: 'Bare' } }).map(section => ({ ...section.picklistValuesByFieldApiName })))
                    .toEqual([{}]);

            });

        });

    });

    describe('loadRecipeRunByRuns', () => {

        it('answers the posted model and the picklist values the panel asks for one row at a time, and no diff copy of them (#266)', () => {

            const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(MOCK_GENERATED_RECIPES_PATH);
            const loadedRecipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, MOCK_WORKSPACE_ROOT);

            expect(loadedRecipe.recipeViewModel).toEqual(RecipeCockpitModelBuild.buildRecipeViewModelByRuns(recipeRuns, MOCK_WORKSPACE_ROOT));
            expect(loadedRecipe.picklistDisplayValuesByObjectApiName).toBeInstanceOf(Map);
            expect(loadedRecipe).not.toHaveProperty('recipePicklistValuesByObjectApiName');

        });

        it('given no run, answers no picklist values', () => {

            expect(RecipeCockpitModelBuild.loadRecipeRunByRuns([], MOCK_WORKSPACE_ROOT).picklistDisplayValuesByObjectApiName.size).toBe(0);

        });

    });

    describe('routePanelMessage, regenerateRecipe (#263)', () => {

        const COMPARED_TREE_KEY = 'Account-thru-Contact';

        const buildComparedPanelState = (): IRecipeCockpitPanelState => ({
            ...RecipeCockpitService.buildInitialPanelState(MOCK_WORKSPACE_ROOT),
            recipeDataMessage: { command: 'recipeData', recipe: buildRecipeViewModel(), renderSequence: 2 }
        });

        // THE BUTTON IS GONE, SO A POSTED regenerateRecipe IS A MESSAGE NO RENDERED CONTROL COULD HAVE SENT
        it('refuses a posted regenerateRecipe for any card, drawn or not', () => {

            const panelState = buildComparedPanelState();

            expect(RecipeCockpitService.routePanelMessage({ command: 'regenerateRecipe', treeKey: COMPARED_TREE_KEY }, panelState)).toBeUndefined();
            expect(RecipeCockpitService.routePanelMessage({ command: 'regenerateRecipe', treeKey: 'Lead-ONLY' }, panelState)).toBeUndefined();
            expect(RecipeCockpitService.routePanelMessage({ command: 'regenerateRecipe' }, panelState)).toBeUndefined();

        });

    });

    describe('routePanelMessage, generateTreecipe (#214)', () => {

        const buildNoRunPanelState = (): IRecipeCockpitPanelState => ({
            ...RecipeCockpitService.buildInitialPanelState(MOCK_WORKSPACE_ROOT),
            recipeDataMessage: { command: 'recipeData', recipe: RecipeCockpitModelBuild.buildRecipeViewModel(path.join(MOCK_WORKSPACE_ROOT, 'doesNotExist')), renderSequence: 3 },
            pendingIsGenerateTreecipeOffered: true,
            isGenerateTreecipeOffered: true
        });

        it('given the no-run empty state is on screen, generates, ignoring any payload', () => {

            expect(RecipeCockpitService.routePanelMessage({ command: 'generateTreecipe', treeKey: 'Account-ONLY', filePath: '/etc/passwd' }, buildNoRunPanelState()))
                .toEqual({ kind: 'generateTreecipe' });

        });

        it('given the panel has not confirmed drawing the no-run model, generates nothing', () => {

            expect(RecipeCockpitService.routePanelMessage({ command: 'generateTreecipe' }, { ...buildNoRunPanelState(), isGenerateTreecipeOffered: false })).toBeUndefined();

        });

        it('given a run is on screen, generates nothing', () => {

            expect(RecipeCockpitService.routePanelMessage({ command: 'generateTreecipe' }, RecipeCockpitService.buildInitialPanelState(MOCK_WORKSPACE_ROOT))).toBeUndefined();

        });

        it('given a generation is already running, starts no second one', () => {

            expect(RecipeCockpitService.routePanelMessage({ command: 'generateTreecipe' }, { ...buildNoRunPanelState(), isGenerateTreecipeInFlight: true })).toBeUndefined();

        });

    });

    describe('buildOrgLabel', () => {

        it('names the alias with the username it points at, or the username alone', () => {

            expect(RecipeCockpitTreecipeDataOrgs.buildOrgLabel({ targetOrgIdentifier: 'devhub', username: 'jd@example.com', alias: 'devhub' })).toBe('devhub (jd@example.com)');
            expect(RecipeCockpitTreecipeDataOrgs.buildOrgLabel({ targetOrgIdentifier: 'jd@example.com', username: 'jd@example.com' })).toBe('jd@example.com');

        });

    });

    describe('the panel script, Recipe Trees view', () => {

        const renderTreeRecipe = (runFolderName = TREE_RUN_FOLDER_NAME) => {
            const panel = runPanelScript();
            const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
            const loadedRecipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, runFolderName);
            const recipe = loadedRecipe.recipeViewModel;
            panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 1 });
            return { panel, recipe, loadedRecipe };
        };

        /*
            Answers the panel's last loadPicklistValues through the REAL router, with the host
            state the panel's "rendered" would have activated -- so the values the panel draws are
            exactly what the host would have posted.
        */
        const answerLastPicklistRequest = (panel: any, loadedRecipe: IRecipeCockpitLoadedRecipe, renderSequence = 1) => {
            const panelState = RecipeCockpitService.buildInitialPanelState(TREE_WORKSPACE_ROOT);
            panelState.recipeDataMessage = { command: 'recipeData', recipe: loadedRecipe.recipeViewModel, renderSequence: renderSequence };
            panelState.picklistDisplayValuesByObjectApiName = loadedRecipe.picklistDisplayValuesByObjectApiName;
            panelState.loadablePicklistKeys = new Set(RecipeCockpitDrawnModel.collectLoadablePicklistKeys(loadedRecipe.recipeViewModel));
            const loadMessage = [...panel.postedHostMessages].reverse().find((hostMessage: any) => hostMessage.command === 'loadPicklistValues');
            const panelAction = RecipeCockpitService.routePanelMessage(loadMessage, panelState);
            if ( panelAction?.kind !== 'postPicklistValues' ) {
                throw new Error('the router did not answer the panel\'s loadPicklistValues');
            }
            panel.postToPanel(panelAction.hostMessage);
            return panelAction.hostMessage;
        };

        const textOf = (panel: any, rootElement: any, className: string) => panel.findAll(rootElement, className).map((element: any) => element.textContent);
        const treeCardsOf = (panel: any) => panel.findAll(panel.cockpitBodyElement, 'treeCard');
        const treeBodyOf = (treeCard: any) => treeCard.children[1];
        const viewOf = (panel: any, className: string) => panel.findAll(panel.cockpitBodyElement, className)[0];
        const clickNamed = (panel: any, rootElement: any, className: string, labelText: string) =>
            panel.findAll(rootElement, className).find((element: any) => element.textContent === labelText).dispatch('click');
        const treeObjectNamed = (panel: any, treeCard: any, objectApiName: string) => panel.findAll(treeCard, 'treeObject')
            .find((objectElement: any) => panel.findAll(objectElement, 'treeObjectName')[0].textContent === objectApiName);
        const treeFieldNamed = (panel: any, objectElement: any, fieldApiName: string) => panel.findAll(objectElement, 'treeField')
            .find((fieldElement: any) => panel.findAll(fieldElement, 'treeFieldName')[0].textContent === fieldApiName);
        const expandTree = (panel: any, treeCard: any) => panel.chooseTreeCard(treeCard);
        const expandTreeObject = (panel: any, objectElement: any) => panel.findAll(objectElement, 'treeObjectToggle')[0].dispatch('click');

        it('draws a toolbar with no view switch, and no global find box, match count or 🔍 scope (#217)', () => {

            const { panel } = renderTreeRecipe();

            expect(panel.isHidden(viewOf(panel, 'treesView'))).toBe(false);
            // THE VIEW SWITCH, THE GLOBAL FIND BOX AND 🔍 ARE GONE, WITH EVERY NODE THEY DREW; SO IS THE CLASSIC LIST
            ['viewButton', 'dataTreeCard', 'filterInput', 'treeMatchCount', 'treeMatch', 'treeScope', 'treeScopeStatus', 'treeScopeClear',
                'classicView', 'classicControls', 'object', 'field', 'matchCount'].forEach(className => {
                expect(panel.findAll(panel.cockpitBodyElement, className)).toEqual([]);
            });
            // THE COMPARISON'S CONTROLS ARE IN THE CARDS, NOT IN THE TOOLBAR
            expect(panel.findAll(panel.cockpitBodyElement.children[0], 'describeInOrg')).toEqual([]);
            expect(panel.findAll(panel.cockpitBodyElement.children[0], 'statusFilter')).toEqual([]);
            expect(panel.findAll(panel.cockpitBodyElement.children[0], 'tabSearchInput')).toEqual([]);
            // #255: THE ORG PICKER IS DRAWN IN EACH CARD'S TREECIPE TAB, NOT IN THE TOOLBAR
            ['dataOrgControls', 'dataOrgSelect', 'dataOrgLoad', 'dataOrgRefresh'].forEach(className => {
                expect(panel.findAll(panel.cockpitBodyElement.children[0], className)).toEqual([]);
            });

        });

        // A MODEL OF THE SAME RUN KEEPS THE READER'S PLACE (#225); ANOTHER RUN STARTS FRESH
        it('starts every search box empty when the next model drawn is another run', () => {

            const { panel, recipe } = renderTreeRecipe();
            panel.expandAllTrees();
            panel.typeIntoFilter('rating');

            panel.postToPanel({ command: 'recipeData', recipe: { ...recipe, selectedRunFolderName: 'recipe-2001-01-01T00-00-00' }, renderSequence: 2 });
            panel.expandAllTrees();

            expect(panel.findAll(panel.cockpitBodyElement, 'tabSearchInput').map((inputElement: any) => inputElement.value)).toEqual(['', '']);
            expect(panel.findAll(panel.cockpitBodyElement, 'treecipesSearchInput').map((inputElement: any) => inputElement.value)).toEqual(['']);
            expect(panel.visibleFieldNamesOf(treeObjectNamed(panel, treeCardsOf(panel)[0], 'Account'))).toEqual([]);
            expect(textOf(panel, treeCardsOf(panel)[0], 'treeObjectCount')).toEqual(['8 fields', '2 fields', '3 fields']);

        });

        // #374: ONE CARD IS DRAWN, THE FIRST, CHOSEN IN THE TREECIPES DROPDOWN; ONLY IT IS BUILT
        it('draws one card per tree, titled by its folder (#389) with no repeated subtitle, with its object and field counts, and shows only the first', () => {

            const { panel } = renderTreeRecipe();
            const treeCards = treeCardsOf(panel);

            expect(treeCards).toHaveLength(2);
            expect(textOf(panel, panel.cockpitBodyElement, 'treeTitle')).toEqual(['Account-thru-OtherChildObject__c', 'Lead-ONLY']);
            expect(panel.findAll(panel.cockpitBodyElement, 'treeFolder').map((folderElement: any) => panel.isHidden(folderElement))).toEqual([true, true]);
            expect(textOf(panel, panel.cockpitBodyElement, 'treeCount')).toEqual(['3 objects · 13 fields', '1 object · 2 fields']);
            expect(panel.shownTreeCards()).toEqual([treeCards[0]]);
            expect(panel.isHidden(treeBodyOf(treeCards[0]))).toBe(false);
            expect(panel.treePickerLabels()).toEqual(['Account-thru-OtherChildObject__c', 'Lead-ONLY']);
            // THE BODY IS BUILT WHEN THE CARD IS FIRST CHOSEN, SO THE OTHER CARD HAS NO TAB STRIP YET, AND NO OBJECT HAS ROWS YET
            expect(panel.findAll(treeCards[1], 'treeTab')).toEqual([]);
            expect(panel.findAll(panel.cockpitBodyElement, 'treeField')).toEqual([]);

        });

        it('given a card is expanded, draws its tabs with Treecipe selected, and its objects in insert order with their lookups', () => {

            const { panel } = renderTreeRecipe();
            const [firstTreeCard] = treeCardsOf(panel);

            expandTree(panel, firstTreeCard);

            expect(panel.isHidden(treeBodyOf(firstTreeCard))).toBe(false);
            // #321: RECORD TYPES IS A SECTION OF THE TREECIPE TAB, NOT A TAB OF ITS OWN
            // #346: TROUBLESHOOTING, THEN #367's QUERY, ON EVERY CARD WITH A FOLDER
            expect(textOf(panel, firstTreeCard, 'treeTab')).toEqual(['Treecipe', 'Previously Used Data Sets', 'Troubleshooting', 'Query', 'Treecipe Adapter', 'Branches']);
            expect(panel.findAll(firstTreeCard, 'treeTab').map((tabElement: any) => tabElement.attributes['aria-selected'])).toEqual(['true', 'false', 'false', 'false', 'false', 'false']);
            // #266: THE COMPARE TAB IS GONE
            expect(RECIPE_COCKPIT_TREE_TABS).toEqual(['treecipe', 'datasets', 'troubleshooting', 'query', 'updater', 'branches']);
            // ONLY TREECIPE IS BUILT: THE DATA SETS TAB BUILDS ITS ROWS ON ITS OWN FIRST OPEN
            expect(panel.findAll(firstTreeCard, 'treeDataset')).toEqual([]);
            expect(textOf(panel, firstTreeCard, 'treeObjectName')).toEqual(['Account', 'Contact', 'OtherChildObject__c']);
            expect(textOf(panel, firstTreeCard, 'treeLookups')).toEqual(['(ParentId, OwnerId → User)', '(AccountId → Account)', '(Contact__c → Contact)']);

        });

        it('given an object is expanded, draws each field with its sized type, its controlling field and a link to its recipe line', () => {

            const { panel, recipe } = renderTreeRecipe();
            const [firstTreeCard] = treeCardsOf(panel);

            expandTree(panel, firstTreeCard);
            const accountElement = treeObjectNamed(panel, firstTreeCard, 'Account');
            const otherChildElement = treeObjectNamed(panel, firstTreeCard, 'OtherChildObject__c');
            expandTreeObject(panel, accountElement);
            expandTreeObject(panel, otherChildElement);

            expect(textOf(panel, treeFieldNamed(panel, accountElement, 'Legacy_Code__c'), 'fieldType')).toEqual(['Text(50)']);
            expect(textOf(panel, treeFieldNamed(panel, accountElement, 'Annual_Budget__c'), 'fieldType')).toEqual(['Currency(18,2)']);
            expect(textOf(panel, treeFieldNamed(panel, otherChildElement, 'Score__c'), 'fieldType')).toEqual(['Number(18,0)']);
            expect(textOf(panel, treeFieldNamed(panel, otherChildElement, 'Ratio__c'), 'fieldType')).toEqual(['Percent(5,2)']);
            expect(textOf(panel, treeFieldNamed(panel, accountElement, 'Sub_Rating__c'), 'controllingField')).toEqual(['controlled by Rating__c']);

            const legacyCodeSource = panel.findAll(treeFieldNamed(panel, accountElement, 'Legacy_Code__c'), 'treeFieldSource')[0];
            expect(legacyCodeSource.textContent).toBe('↗ yml');

            legacyCodeSource.dispatch('click');

            const openSourceMessage = panel.postedHostMessages[panel.postedHostMessages.length - 1];
            expect(openSourceMessage).toEqual({ command: 'openSource', filePath: recipe.objects[0].recipeFilePath, lineNumber: 12 });
            // THE SAME ALLOW-LIST AS THE CLASSIC LIST: THE TREE OFFERS NOTHING THE MODEL DID NOT NAME
            expect(RecipeCockpitDrawnModel.collectOpenableSourceKeys(recipe)).toContain(RecipeCockpitDrawnModel.buildOpenSourceKey(openSourceMessage.filePath, openSourceMessage.lineNumber));

        });

        it('draws a self-lookup\'s nested iteration as its own object, opening its own lines, and counts the object once (#188)', () => {

            const selfLookupRecipeText = fs.readFileSync(path.join(__dirname, 'mocks', 'recipeWriter', 'recipe-fakerjs-selfLookup--RelationshipTree_1.yml'), 'utf-8');
            const selfLookupLines = selfLookupRecipeText.split('\n');
            const recipeFilePath = path.join(TREE_WORKSPACE_ROOT, 'recipe.yml');
            const buildObject = (objectApiName: string, fieldApiNames: string[]) => ({
                objectApiName: objectApiName,
                recipeFilePath: '',
                fields: fieldApiNames.map(fieldApiName => ({ fieldApiName: fieldApiName, fieldLabel: '', fieldType: 'Text', fieldTypeWithSize: 'Text', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false }))
            });
            const objects = RecipeCockpitModelBuild.attachRecipeSources(
                [buildObject('Account', ['Name', 'ParentId']), buildObject('Contact', ['Name', 'AccountId'])],
                [{ filePath: recipeFilePath, objectEntries: RecipeCockpitModelBuild.parseRecipeSource(selfLookupRecipeText) }]
            );
            const { trees } = RecipeCockpitModelBuild.buildRecipeTreeViewModels({
                recipeTrees: [{ objectApiNames: ['Account', 'Contact'] }],
                parentLookupsByObjectApiName: new Map([['Account', [{ fieldApiName: 'ParentId', parentObjectApiName: 'Account' }]]])
            }, objects, [], TREE_WORKSPACE_ROOT);

            const { panel, recipe: treeRecipe } = renderTreeRecipe();
            const recipe = { ...treeRecipe, objects: objects, trees: trees };
            panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 2 });

            const [treeCard] = treeCardsOf(panel);
            expect(textOf(panel, treeCard, 'treeCount')).toEqual(['2 objects · 4 fields']);

            expandTree(panel, treeCard);
            expect(textOf(panel, treeCard, 'treeObjectName')).toEqual(['Account', 'Account', 'Contact']);
            expect(textOf(panel, treeCard, 'treeNicknameText')).toEqual(['Account_NickName', 'Account_child_NickName', 'Contact_NickName']);
            expect(textOf(panel, treeCard, 'treeIteration')).toEqual(['nested under Account_NickName']);

            const [, iterationElement] = panel.findAll(treeCard, 'treeObject');
            panel.findAll(iterationElement, 'treeObjectName')[0].dispatch('click');
            expect(panel.postedHostMessages[panel.postedHostMessages.length - 1]).toEqual({ command: 'openSource', filePath: recipeFilePath, lineNumber: objects[0].iterations[0].lineNumber });
            expect(selfLookupLines[objects[0].iterations[0].lineNumber]).toBe('      nickname: Account_child_NickName');

            expandTreeObject(panel, iterationElement);
            panel.findAll(treeFieldNamed(panel, iterationElement, 'ParentId'), 'treeFieldSource')[0].dispatch('click');
            const openSourceMessage = panel.postedHostMessages[panel.postedHostMessages.length - 1];
            expect(selfLookupLines[openSourceMessage.lineNumber - 1]).toBe('        ParentId: Account_NickName');
            expect(RecipeCockpitDrawnModel.collectOpenableSourceKeys(recipe)).toContain(RecipeCockpitDrawnModel.buildOpenSourceKey(openSourceMessage.filePath, openSourceMessage.lineNumber));

            const [accountElement] = panel.findAll(treeCard, 'treeObject');
            expandTreeObject(panel, accountElement);
            panel.findAll(treeFieldNamed(panel, accountElement, 'ParentId'), 'treeFieldSource')[0].dispatch('click');
            expect(selfLookupLines[panel.postedHostMessages[panel.postedHostMessages.length - 1].lineNumber - 1]).toBe('    ParentId: ### TODO -- REFERENCE ID REQUIRED -- Account');

        });

        it('a search for an iteration\'s nickname finds it, and an iteration naming no nickname the object holds is not drawn (#188)', () => {

            const selfLookupRecipeText = fs.readFileSync(path.join(__dirname, 'mocks', 'recipeWriter', 'recipe-fakerjs-selfLookup--RelationshipTree_1.yml'), 'utf-8');
            const recipeFilePath = path.join(TREE_WORKSPACE_ROOT, 'recipe.yml');
            const [accountObject] = RecipeCockpitModelBuild.attachRecipeSources(
                [{ objectApiName: 'Account', recipeFilePath: '', fields: [] }],
                [{ filePath: recipeFilePath, objectEntries: RecipeCockpitModelBuild.parseRecipeSource(selfLookupRecipeText) }]
            );
            accountObject.iterations[0].fields.push({ fieldApiName: 'Iteration_Only__c', lineNumber: 99, recipeValue: 'branch' });
            // A SECOND TOP-LEVEL OCCURRENCE, AS A HAND EDIT WRITES ONE, NAMES NO PARENT AND IS NOT LABELLED NESTED
            accountObject.iterations.push({ nickname: 'Account_Second_NickName', lineNumber: 1, fields: [] });

            const { panel, recipe: treeRecipe } = renderTreeRecipe();
            panel.postToPanel({ command: 'recipeData', renderSequence: 2, recipe: { ...treeRecipe, objects: [accountObject], trees: [{
                treeKey: 'tree', title: 'tree', folderName: 'tree', fieldCount: 0,
                objects: [
                    { objectApiName: 'Account', parentLookups: [] },
                    { objectApiName: 'Account', parentLookups: [], iterationNickname: 'Account_child_NickName' },
                    { objectApiName: 'Account', parentLookups: [], iterationNickname: 'Account_Second_NickName' },
                    { objectApiName: 'Account', parentLookups: [], iterationNickname: 'Not_An_Iteration' }
                ]
            }] } });

            const [treeCard] = treeCardsOf(panel);
            expandTree(panel, treeCard);
            expect(textOf(panel, treeCard, 'treeObjectName')).toEqual(['Account', 'Account', 'Account']);
            expect(textOf(panel, treeCard, 'treeNicknameText')).toEqual(['Account_NickName', 'Account_child_NickName', 'Account_Second_NickName']);
            expect(textOf(panel, treeCard, 'treeIteration')).toEqual(['nested under Account_NickName']);

            const [, iterationElement] = panel.findAll(treeCard, 'treeObject');
            expandTreeObject(panel, iterationElement);
            // A FIELD ONLY THE ITERATION WRITES IS A ROW OF ITS OWN, READ FROM THE RECIPE FILE
            expect(textOf(panel, iterationElement, 'treeFieldName')).toEqual(['Name', 'ParentId', 'Iteration_Only__c']);
            expect(textOf(panel, treeFieldNamed(panel, iterationElement, 'Iteration_Only__c'), 'recipeFileOnly')).toEqual(['read from the recipe file']);

            panel.typeIntoFilter('branch');
            expect(panel.isHidden(treeFieldNamed(panel, iterationElement, 'Iteration_Only__c'))).toBe(false);
            expect(panel.isHidden(treeFieldNamed(panel, iterationElement, 'Name'))).toBe(true);

            panel.typeIntoFilter('account_child');
            const [accountElement] = panel.findAll(treeCard, 'treeObject');
            expect(textOf(panel, iterationElement, 'treeObjectCount')).toEqual(['3 fields']);
            expect(textOf(panel, accountElement, 'treeObjectCount')).toEqual(['no matching fields']);

        });

        it('opens a picklist\'s value tiles, asked for on every open, with each record type\'s values listed under them, and says when a picklist has none', () => {

            const { panel, loadedRecipe } = renderTreeRecipe();
            const [firstTreeCard] = treeCardsOf(panel);

            expandTree(panel, firstTreeCard);
            const accountElement = treeObjectNamed(panel, firstTreeCard, 'Account');
            expandTreeObject(panel, accountElement);

            const ratingRow = treeFieldNamed(panel, accountElement, 'Rating__c');
            expect(panel.isHidden(panel.findAll(ratingRow, 'picklistValues')[0])).toBe(true);
            expect(panel.findAll(ratingRow, 'picklistTile')).toEqual([]);
            expect(panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'loadPicklistValues')).toEqual([]);

            panel.findAll(ratingRow, 'picklistToggle')[0].dispatch('click');

            // THE PLACE IS SAVED AFTER THE CLICK TOO, SO THE REQUEST IS THE LAST MESSAGE THAT IS NOT A savePlace
            expect(panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command !== 'savePlace').pop()).toEqual({ command: 'loadPicklistValues', objectApiName: 'Account', fieldApiName: 'Rating__c', treeKey: loadedRecipe.recipeViewModel.trees[0].treeKey });
            expect(textOf(panel, ratingRow, 'picklistLoading')).toEqual(['Loading values…']);

            answerLastPicklistRequest(panel, loadedRecipe);

            const ratingValuesElement = panel.findAll(ratingRow, 'picklistValues')[0];
            const ratingTiles = panel.findAll(ratingValuesElement, 'picklistTile');
            expect(ratingTiles.map((element: any) => element.children.map((child: any) => child.textContent))).toEqual([['✓', 'Hot'], ['✓', 'Warm'], ['✓', 'Cold']]);
            expect(textOf(panel, ratingValuesElement, 'recordTypeHeading')).toEqual(['Record type: Business', 'Record type: Partner']);
            expect(textOf(panel, ratingValuesElement, 'picklistValue')).toEqual(['Hot', 'Warm', 'Cold', 'Hot', 'Warm', 'Cold']);

            panel.findAll(ratingRow, 'picklistEditorCancel')[0].dispatch('click');
            expect(panel.isHidden(ratingValuesElement)).toBe(true);

            // A SECOND OPEN ASKS AGAIN: AN EDIT SINCE THE FIRST CHANGES WHICH TILES START TICKED
            const requestCount = panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'loadPicklistValues').length;
            panel.findAll(ratingRow, 'picklistToggle')[0].dispatch('click');
            expect(panel.isHidden(ratingValuesElement)).toBe(false);
            expect(panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'loadPicklistValues')).toHaveLength(requestCount + 1);

            const regionsRow = treeFieldNamed(panel, accountElement, 'Regions__c');
            panel.findAll(regionsRow, 'picklistToggle')[0].dispatch('click');
            answerLastPicklistRequest(panel, loadedRecipe);
            expect(textOf(panel, regionsRow, 'picklistEmpty')).toEqual(['no values']);

            expect(panel.findAll(treeFieldNamed(panel, accountElement, 'Legacy_Code__c'), 'picklistToggle')).toEqual([]);

        });

        const toggleGlyphPathOf = (toggleElement: any) => toggleElement.children[0].children[0].attributes.d;

        // #277: THE ▸/▾ IS A PATH CENTRED IN ITS BOX, NOT A FONT GLYPH ON THE TEXT BASELINE; #227: ONE PATH, TURNED BY CSS ON aria-expanded
        // #307: AN OPEN CHEVRON POINTING RIGHT, WHOSE BOX IS CENTRED ON (12, 12) SO THE QUARTER TURN POINTS IT DOWN IN PLACE
        it('draws the toggle glyph as an open chevron pointing right, centred in its view box', () => {

            expect(RECIPE_COCKPIT_TOGGLE_COLLAPSED_GLYPH_PATH).not.toMatch(/Z/i);
            const coordinates = (RECIPE_COCKPIT_TOGGLE_COLLAPSED_GLYPH_PATH.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
            const xs = coordinates.filter((_value, index) => index % 2 === 0);
            const ys = coordinates.filter((_value, index) => index % 2 === 1);
            expect(xs).toHaveLength(3);
            expect((Math.min(...xs) + Math.max(...xs)) / 2).toBe(12);
            expect((Math.min(...ys) + Math.max(...ys)) / 2).toBe(12);
            expect(xs[1]).toBeGreaterThan(xs[0]);
            expect(xs[2]).toBe(xs[0]);

        });

        // #374: A CARD HAS NO ▸ OF ITS OWN; AN OBJECT'S IS THE TREECIPE TAB'S ONE TOGGLE
        it('draws every Treecipe toggle as one svg chevron that keeps its path and says its state in aria-expanded', () => {

            const { panel } = renderTreeRecipe();
            const [firstTreeCard] = treeCardsOf(panel);

            expect(panel.findAll(panel.cockpitBodyElement, 'treeToggle')).toEqual([]);

            const accountElement = treeObjectNamed(panel, firstTreeCard, 'Account');
            const objectToggle = panel.findAll(accountElement, 'treeObjectToggle')[0];
            expect(objectToggle.classList.contains('chevronToggle')).toBe(true);
            expect(objectToggle.textContent).toBe('');
            expect(objectToggle.children[0].namespaceURI).toBe('http://www.w3.org/2000/svg');
            expect(objectToggle.children[0].attributes['aria-hidden']).toBe('true');
            expect(objectToggle.children[0].attributes.class).toBe('toggleGlyph');
            expect(toggleGlyphPathOf(objectToggle)).toBe(RECIPE_COCKPIT_TOGGLE_COLLAPSED_GLYPH_PATH);
            expect(objectToggle.attributes['aria-expanded']).toBe('false');
            expandTreeObject(panel, accountElement);
            expect(objectToggle.attributes['aria-expanded']).toBe('true');
            expect(toggleGlyphPathOf(objectToggle)).toBe(RECIPE_COCKPIT_TOGGLE_COLLAPSED_GLYPH_PATH);

        });

        // #343, #465: A PICKLIST'S VALUES OPEN FROM A BUTTON THAT SAYS WHAT IT DOES, NOT FROM A CHEVRON
        it('draws a picklist\'s toggle as an "Edit values" text button that says its state in aria-expanded', () => {

            const { panel } = renderTreeRecipe();
            const [firstTreeCard] = treeCardsOf(panel);
            expandTree(panel, firstTreeCard);
            const accountElement = treeObjectNamed(panel, firstTreeCard, 'Account');
            expandTreeObject(panel, accountElement);

            const picklistToggle = panel.findAll(treeFieldNamed(panel, accountElement, 'Rating__c'), 'picklistToggle')[0];
            expect(picklistToggle.tagName).toBe('button');
            expect(picklistToggle.textContent).toBe(RECIPE_COCKPIT_PICKLIST_EDIT_VALUES_LABEL);
            expect(panel.findAll(picklistToggle, 'toggleGlyph')).toEqual([]);
            expect(picklistToggle.attributes['aria-label']).toBe('Edit values of Rating__c');
            expect(picklistToggle.attributes['aria-expanded']).toBe('false');
            picklistToggle.dispatch('click');
            expect(picklistToggle.attributes['aria-expanded']).toBe('true');
            expect(picklistToggle.textContent).toBe(RECIPE_COCKPIT_PICKLIST_EDIT_VALUES_LABEL);
            // HIDDEN WHILE THE TILES ARE OPEN (#495): × CLOSES THEM WHILE THE VALUES LOAD
            expect(panel.isHidden(picklistToggle)).toBe(true);
            panel.findAll(treeFieldNamed(panel, accountElement, 'Rating__c'), 'picklistEditorClose')[0].dispatch('click');
            expect(panel.isHidden(picklistToggle)).toBe(false);
            expect(picklistToggle.attributes['aria-expanded']).toBe('false');
            expect(picklistToggle.textContent).toBe(RECIPE_COCKPIT_PICKLIST_EDIT_VALUES_LABEL);
            expect(RECIPE_COCKPIT_PICKLIST_EDIT_VALUES_LABEL).toBe('Edit values');

        });

        // #398: THE HEADER IS CHECKBOX, EDIT BUTTON, NAME FOR EVERY FIELD; A PICKLIST'S BUTTON IS UNDER ITS FAKER VALUE
        it('puts every field name right after its checkbox and edit button, and a picklist\'s Edit values after its faker value', () => {

            const { panel } = renderTreeRecipe();
            const [firstTreeCard] = treeCardsOf(panel);
            expandTree(panel, firstTreeCard);
            const accountElement = treeObjectNamed(panel, firstTreeCard, 'Account');
            expandTreeObject(panel, accountElement);

            const leadingClassesOf = (fieldApiName: string) => {
                const headerChildren = treeFieldNamed(panel, accountElement, fieldApiName).children[0].children;
                const nameIndex = headerChildren.findIndex((child: any) => child.classList.contains('treeFieldName'));
                return headerChildren.slice(0, nameIndex).map((child: any) => child.classList);
            };

            ['Rating__c', 'Legacy_Code__c'].forEach(fieldApiName => {
                const leadingClasses = leadingClassesOf(fieldApiName);
                expect(leadingClasses.length).toBe(2);
                expect(leadingClasses[0].contains('treeFieldInclude')).toBe(true);
                expect(leadingClasses[1].contains('treeFieldFixedValue')).toBe(true);
            });
            expect(panel.findAll(panel.cockpitBodyElement, 'picklistToggleSpacer')).toEqual([]);

            const ratingRow = treeFieldNamed(panel, accountElement, 'Rating__c');
            const rowClassIndex = (className: string) => ratingRow.children.findIndex((child: any) => child.classList.contains(className));
            expect(panel.findAll(ratingRow.children[0], 'picklistToggle')).toEqual([]);
            expect(rowClassIndex('expressionRow')).toBeGreaterThan(0);
            expect(rowClassIndex('picklistSection')).toBeGreaterThan(rowClassIndex('expressionRow'));
            expect(ratingRow.children[rowClassIndex('picklistSection')].children[0].classList.contains('picklistToggle')).toBe(true);

            const legacyRow = treeFieldNamed(panel, accountElement, 'Legacy_Code__c');
            expect(panel.findAll(legacyRow, 'picklistSection')).toEqual([]);
            expect(panel.findAll(legacyRow, 'picklistToggle')).toEqual([]);

        });

        it('still draws Edit values, under the header, for a picklist with no faker value line (#398)', () => {

            const panel = runPanelScript();
            const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
            const recipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, TREE_RUN_FOLDER_NAME).recipeViewModel;
            const ratingField = recipe.objects.find(objectViewModel => objectViewModel.objectApiName === 'Account')?.fields.find(field => field.fieldApiName === 'Rating__c');
            expect(ratingField?.isPicklist).toBe(true);
            delete ratingField?.recipeValue;
            panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 1 });

            const [firstTreeCard] = treeCardsOf(panel);
            expandTree(panel, firstTreeCard);
            const accountElement = treeObjectNamed(panel, firstTreeCard, 'Account');
            expandTreeObject(panel, accountElement);
            const ratingRow = treeFieldNamed(panel, accountElement, 'Rating__c');

            expect(panel.findAll(ratingRow, 'expressionRow')).toEqual([]);
            expect(ratingRow.children[0].classList.contains('treeFieldHeader')).toBe(true);
            expect(panel.findAll(ratingRow, 'picklistToggle')).toHaveLength(1);
            expect(ratingRow.children[ratingRow.children.length - 1].classList.contains('picklistSection')).toBe(true);

        });

        // #277: THE VALUES OPEN UNDER THE ROW THAT WAS CLICKED, NEVER ABOVE IT
        it('opens a picklist\'s values at the bottom of its own row, after its header, expression and Edit values', () => {

            const { panel } = renderTreeRecipe();
            const [firstTreeCard] = treeCardsOf(panel);
            expandTree(panel, firstTreeCard);
            const accountElement = treeObjectNamed(panel, firstTreeCard, 'Account');
            expandTreeObject(panel, accountElement);
            const ratingRow = treeFieldNamed(panel, accountElement, 'Rating__c');

            panel.findAll(ratingRow, 'picklistToggle')[0].dispatch('click');

            expect(ratingRow.children[0].classList.contains('treeFieldHeader')).toBe(true);
            const picklistSection = ratingRow.children[ratingRow.children.length - 1];
            expect(picklistSection.classList.contains('picklistSection')).toBe(true);
            expect(picklistSection.children.map((child: any) => child.classList.contains('picklistToggle') ? 'toggle' : child.classList.contains('picklistValues') ? 'values' : 'other'))
                .toEqual(['toggle', 'values']);

        });

        it('ignores values answered for a model that is no longer on screen, or for a row that did not ask', () => {

            const { panel, recipe, loadedRecipe } = renderTreeRecipe();
            const [firstTreeCard] = treeCardsOf(panel);
            expandTree(panel, firstTreeCard);
            const accountElement = treeObjectNamed(panel, firstTreeCard, 'Account');
            expandTreeObject(panel, accountElement);
            const ratingRow = treeFieldNamed(panel, accountElement, 'Rating__c');
            panel.findAll(ratingRow, 'picklistToggle')[0].dispatch('click');

            panel.postToPanel({ command: 'picklistValues', objectApiName: 'Account', fieldApiName: 'Rating__c', picklistValues: ['Stale'], recordTypePicklistValues: [], renderSequence: 7 });
            panel.postToPanel({ command: 'picklistValues', objectApiName: 'Account', fieldApiName: 'Regions__c', picklistValues: ['Unasked'], recordTypePicklistValues: [], renderSequence: 1 });

            expect(textOf(panel, ratingRow, 'picklistLoading')).toEqual(['Loading values…']);
            expect(textOf(panel, panel.cockpitBodyElement, 'picklistValue')).toEqual([]);

            // A NEWER MODEL OF ANOTHER RUN DROPS THE OLD ROW'S REQUEST, SO ITS LATE ANSWER DRAWS NOTHING EITHER
            panel.postToPanel({ command: 'recipeData', recipe: { ...recipe, selectedRunFolderName: 'recipe-2001-01-01T00-00-00' }, renderSequence: 2 });
            answerLastPicklistRequest(panel, loadedRecipe, 2);
            expect(textOf(panel, panel.cockpitBodyElement, 'picklistValue')).toEqual([]);

        });

        it('writes every value from the model as text, never as markup', () => {

            const { panel, loadedRecipe } = renderTreeRecipe();
            const hostileValue = '<img src=x onerror=alert(1)>';
            loadedRecipe.picklistDisplayValuesByObjectApiName.get('Account').get('Rating__c').picklistValues = [hostileValue];

            const [firstTreeCard] = treeCardsOf(panel);
            expandTree(panel, firstTreeCard);
            const accountElement = treeObjectNamed(panel, firstTreeCard, 'Account');
            expandTreeObject(panel, accountElement);
            const ratingRow = treeFieldNamed(panel, accountElement, 'Rating__c');
            panel.findAll(ratingRow, 'picklistToggle')[0].dispatch('click');
            answerLastPicklistRequest(panel, loadedRecipe);

            expect(textOf(panel, ratingRow, 'picklistValue')[0]).toBe(hostileValue);
            expect(RecipeCockpitShell.buildWebviewShellHtml('testNonce')).not.toContain('innerHTML');

        });

        it('given a search in one card\'s Treecipe tab, narrows only that card, and hides an object with no match (#762)', () => {

            const { panel } = renderTreeRecipe();
            const [firstTreeCard, secondTreeCard] = treeCardsOf(panel);
            panel.expandAllTrees();

            panel.typeIntoFilter('status', secondTreeCard);

            const leadElement = treeObjectNamed(panel, secondTreeCard, 'Lead');
            expect(panel.visibleFieldNamesOf(leadElement)).toEqual(['Status']);
            expect(textOf(panel, secondTreeCard, 'tabMatchCount')).toEqual(['1 of 2 fields']);
            // THE OTHER CARD'S STRUCTURE TAB IS AS IT WAS
            expect(textOf(panel, firstTreeCard, 'tabMatchCount')).toEqual(['13 fields']);
            expect(textOf(panel, firstTreeCard, 'treeObjectCount')).toEqual(['8 fields', '2 fields', '3 fields']);
            expect(panel.findAll(firstTreeCard, 'treeObjectBody').every((bodyElement: any) => panel.isHidden(bodyElement))).toBe(true);

            panel.typeIntoFilter('status', firstTreeCard);

            expect(panel.isHidden(treeBodyOf(firstTreeCard))).toBe(false);
            expect(textOf(panel, firstTreeCard, 'treeObjectName')).toEqual(['Account', 'Contact', 'OtherChildObject__c']);
            expect(panel.findAll(firstTreeCard, 'treeObject').every((objectElement: any) => panel.isHidden(objectElement))).toBe(true);
            expect(textOf(panel, firstTreeCard, 'tabMatchCount')).toEqual(['no matches']);

        });

        it('keeps each search box\'s text when the reader switches tabs or collapses the card', () => {

            const { panel } = renderTreeRecipe();
            const [firstTreeCard] = treeCardsOf(panel);
            expandTree(panel, firstTreeCard);

            panel.typeIntoFilter('rating');
            panel.openTab(firstTreeCard, 'Previously Used Data Sets');
            panel.openTab(firstTreeCard, 'Treecipe');
            expandTree(panel, firstTreeCard);
            expandTree(panel, firstTreeCard);

            expect(panel.findAll(panel.tabPanelOf(firstTreeCard, 'treeStructure'), 'tabSearchInput')[0].value).toBe('rating');
            expect(panel.visibleFieldNamesOf(treeObjectNamed(panel, firstTreeCard, 'Account'))).toEqual(['Rating__c', 'Sub_Rating__c']);

        });

        it('given the search is cleared, puts back the objects the reader had open', () => {

            const { panel } = renderTreeRecipe();
            const [firstTreeCard] = treeCardsOf(panel);
            expandTree(panel, firstTreeCard);
            const accountElement = treeObjectNamed(panel, firstTreeCard, 'Account');
            const contactElement = treeObjectNamed(panel, firstTreeCard, 'Contact');
            expandTreeObject(panel, contactElement);

            panel.typeIntoFilter('rating');
            expect(panel.isHidden(panel.objectBodyOf(accountElement))).toBe(false);
            expect(panel.isHidden(panel.objectBodyOf(contactElement))).toBe(true);

            panel.typeIntoFilter('');

            expect(panel.isHidden(panel.objectBodyOf(accountElement))).toBe(true);
            expect(panel.isHidden(panel.objectBodyOf(contactElement))).toBe(false);
            expect(textOf(panel, firstTreeCard, 'tabMatchCount')).toEqual(['13 fields']);

        });

        it('opens at most the auto-expand limit of matching objects, and each card\'s search box spends its own budget', () => {

            const buildManyObjects = (prefix: string) => Array.from({ length: RECIPE_COCKPIT_AUTO_EXPAND_OBJECT_LIMIT + 5 }, (unusedValue, objectIndex) => ({
                objectApiName: `${prefix}${objectIndex}__c`,
                recipeFilePath: '',
                fields: [{ fieldApiName: 'Shared__c', fieldLabel: '', fieldType: 'Text', fieldTypeWithSize: 'Text', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false }]
            }));
            const firstObjects = buildManyObjects('First');
            const secondObjects = buildManyObjects('Second');
            const buildTree = (treeKey: string, objects: any[]) => ({
                treeKey: treeKey, title: 'Relationship Tree', folderName: treeKey, fieldCount: objects.length,
                objects: objects.map(objectViewModel => ({ objectApiName: objectViewModel.objectApiName, parentLookups: [] as any[] }))
            });

            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', renderSequence: 1, recipe: buildRecipeViewModel({
                objects: [...firstObjects, ...secondObjects],
                trees: [buildTree('First', firstObjects), buildTree('Second', secondObjects)]
            }) });
            panel.expandAllTrees();
            const [firstTreeCard, secondTreeCard] = treeCardsOf(panel);

            panel.typeIntoFilter('shared', firstTreeCard);
            panel.typeIntoFilter('shared', secondTreeCard);

            [firstTreeCard, secondTreeCard].forEach(treeCard => {
                const openedBodies = panel.findAll(treeCard, 'treeObjectBody').filter((bodyElement: any) => !panel.isHidden(bodyElement));
                expect(openedBodies).toHaveLength(RECIPE_COCKPIT_AUTO_EXPAND_OBJECT_LIMIT);
                expect(textOf(panel, treeCard, 'treeObjectCount').slice(RECIPE_COCKPIT_AUTO_EXPAND_OBJECT_LIMIT)).toEqual(Array(5).fill('1 of 1 field'));
            });

        });

        it('stops opening objects once the next would pass the row budget, and always opens the first', () => {

            const buildWideObject = (objectApiName: string, fieldCount: number) => ({
                objectApiName: objectApiName,
                recipeFilePath: '',
                fields: Array.from({ length: fieldCount }, (unusedValue, fieldIndex) => ({
                    fieldApiName: `Shared_${fieldIndex}__c`, fieldLabel: '', fieldType: 'Text', fieldTypeWithSize: 'Text', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false
                }))
            });
            const wideObjects = [buildWideObject('Widest__c', RECIPE_COCKPIT_AUTO_EXPAND_ROW_BUDGET + 1), buildWideObject('Narrow__c', 1)];

            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', renderSequence: 1, recipe: buildRecipeViewModel({
                objects: wideObjects,
                trees: [{ treeKey: 'Widest__c-thru-Narrow__c', title: 'Widest__c-thru-Narrow__c', folderName: 'Widest__c-thru-Narrow__c', fieldCount: wideObjects[0].fields.length + 1,
                          objects: wideObjects.map(objectViewModel => ({ objectApiName: objectViewModel.objectApiName, parentLookups: [] })) }]
            }) });

            panel.expandAllTrees();
            panel.typeIntoFilter('shared');

            const [treeCard] = treeCardsOf(panel);
            expect(panel.findAll(treeCard, 'treeObjectBody').map((bodyElement: any) => !panel.isHidden(bodyElement))).toEqual([true, false]);
            expect(panel.findAll(treeCard, 'treeObjectCount').map((element: any) => element.textContent)).toEqual([
                `${RECIPE_COCKPIT_AUTO_EXPAND_ROW_BUDGET + 1} of ${RECIPE_COCKPIT_AUTO_EXPAND_ROW_BUDGET + 1} fields`, '1 of 1 field'
            ]);

        });

        it('given a run with no tree data, draws one card per recipe file and the notice that says why', () => {

            const { panel } = renderTreeRecipe(LEGACY_TREE_RUN_FOLDER_NAME);

            expect(textOf(panel, panel.cockpitBodyElement, 'treeFolder')).toEqual(['Account-thru-Contact', 'Lead-ONLY']);
            expect(textOf(panel, panel.cockpitBodyElement, 'notice')).toEqual([RECIPE_COCKPIT_TREE_DATA_MISSING_NOTICE]);

            expandTree(panel, treeCardsOf(panel)[0]);
            expect(panel.findAll(treeCardsOf(panel)[0], 'treeLookups')).toEqual([]);

        });

        it('given an object named __proto__ in a hand-edited wrapper, still lists it in its card', () => {

            const prototypeNamedObject = { objectApiName: '__proto__', recipeFilePath: '', fields: [] as any[] };
            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', renderSequence: 1, recipe: buildRecipeViewModel({
                objects: [prototypeNamedObject],
                trees: [{ treeKey: '__proto__-ONLY', title: '__proto__-ONLY', folderName: '__proto__-ONLY', fieldCount: 0, objects: [{ objectApiName: '__proto__', parentLookups: [] }] }]
            }) });

            const [treeCard] = treeCardsOf(panel);
            expandTree(panel, treeCard);

            expect(textOf(panel, treeCard, 'treeObjectName')).toEqual(['__proto__']);
            expect(textOf(panel, treeCard, 'treeCount')).toEqual(['1 object · 0 fields']);

        });

        // WHAT IS SEARCHABLE IS WHAT IS ON SCREEN: THE STRUCTURE TAB DRAWS THE TYPE WITH ITS SIZE
        it('matches a field by the sized type the Treecipe tab draws', () => {

            const { panel } = renderTreeRecipe();
            panel.expandAllTrees();

            panel.typeIntoFilter('text(50)');
            expect(textOf(panel, treeCardsOf(panel)[0], 'tabMatchCount')).toEqual(['1 of 13 fields']);

        });

        it('answers every row that asked for the same picklist, not only the last', () => {

            const { panel, recipe, loadedRecipe } = renderTreeRecipe();
            const leadObject = recipe.objects.find(objectViewModel => objectViewModel.objectApiName === 'Lead');
            const repeatedRecipe = { ...recipe, objects: recipe.objects.map(objectViewModel => objectViewModel === leadObject
                ? { ...leadObject, fields: [...leadObject.fields, leadObject.fields.find(fieldViewModel => fieldViewModel.fieldApiName === 'Status')] }
                : objectViewModel) };
            panel.postToPanel({ command: 'recipeData', recipe: repeatedRecipe, renderSequence: 1 });

            const [, leadTreeCard] = treeCardsOf(panel);
            expandTree(panel, leadTreeCard);
            const leadElement = treeObjectNamed(panel, leadTreeCard, 'Lead');
            expandTreeObject(panel, leadElement);
            panel.findAll(leadElement, 'picklistToggle').forEach((toggleElement: any) => toggleElement.dispatch('click'));

            answerLastPicklistRequest(panel, loadedRecipe);

            expect(panel.findAll(leadElement, 'picklistValues').map((element: any) => textOf(panel, element, 'picklistValue'))).toEqual([
                ['Open', 'Closed'], ['Open', 'Closed']
            ]);

        });

        // AN INSERT RELOADS INTO THE CARDS WITH THE CARD IT WAS ASKED FROM OPEN ON ITS TREECIPE TAB, WHOSE ORG PICKER ASKS FOR ITS ORGS (#255)
        it('given a reload focused on a card\'s Treecipe tab, opens that card on Treecipe and asks for the orgs after the ack', () => {

            const panel = runPanelScript();
            const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
            const recipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, TREE_RUN_FOLDER_NAME).recipeViewModel;
            panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 1, focusTree: { treeKey: 'Lead-ONLY', tab: 'treecipe' } });

            const [firstTreeCard, leadTreeCard] = treeCardsOf(panel);

            expect(panel.isHidden(firstTreeCard)).toBe(true);
            expect(panel.isHidden(leadTreeCard)).toBe(false);
            expect(panel.isHidden(treeBodyOf(leadTreeCard))).toBe(false);
            expect(panel.findAll(leadTreeCard, 'selected').map((element: any) => element.textContent)).toEqual(['Treecipe']);
            const postedCommands = panel.postedHostMessages.map((hostMessage: any) => hostMessage.command);
            expect(postedCommands.filter((command: string) => command === 'loadDataOrgs')).toHaveLength(1);
            expect(postedCommands.indexOf('loadDataOrgs')).toBeGreaterThan(postedCommands.indexOf('rendered'));

        });

        // #266: A FOCUS NAMING THE REMOVED COMPARE TAB OPENS THE CARD ON TREECIPE, WHOSE ORG PICKER ASKS FOR ITS ORGS
        it('given a reload focused on a card\'s removed Compare tab, opens that card on Treecipe', () => {

            const panel = runPanelScript();
            const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
            const recipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, TREE_RUN_FOLDER_NAME).recipeViewModel;
            panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 1, focusTree: { treeKey: 'Lead-ONLY', tab: 'compare' } });

            const [, leadTreeCard] = treeCardsOf(panel);

            expect(panel.postedHostMessages.map((hostMessage: any) => hostMessage.command)).not.toContain('renderFailed');
            expect(panel.isHidden(treeBodyOf(leadTreeCard))).toBe(false);
            expect(panel.findAll(leadTreeCard, 'selected').map((element: any) => element.textContent)).toEqual(['Treecipe']);
            expect(panel.findAll(leadTreeCard, 'treeTab').map((element: any) => element.textContent)).not.toContain('Compare');

        });

        it('given a model with objects and no trees, says so in the trees view', () => {

            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', renderSequence: 1, recipe: buildRecipeViewModel({
                objects: [{ objectApiName: 'Lead', recipeFilePath: '', fields: [] }]
            }) });

            expect(textOf(panel, viewOf(panel, 'treesView'), 'emptyState')).toEqual(['This run has no relationship trees to show. Run "Generate Treecipe" again to draw its objects in relationship trees.']);

        });

    });

    describe('the panel script, executed', () => {

        const renderFixtureRecipe = () => {
            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', recipe: RecipeCockpitModelBuild.buildRecipeViewModel(MOCK_WORKSPACE_ROOT), renderSequence: 1 });
            return panel;
        };

        it('announces itself ready on load, and shows it is still connecting until the host answers', () => {

            const panel = runPanelScript();

            expect(panel.postedHostMessages).toEqual([{ command: 'ready' }]);
            expect(panel.loadStatusText()).toEqual([RECIPE_COCKPIT_PENDING_ACKNOWLEDGEMENT]);

        });

        it('reports each load phase the host sends in its status line', () => {

            const panel = runPanelScript();

            panel.postToPanel({ command: 'loadPhase', message: RECIPE_COCKPIT_LOAD_STEPS.readingObjectsWrapper, loadKind: 'reload' });

            expect(panel.loadStatusText()).toEqual([RECIPE_COCKPIT_LOAD_STEPS.readingObjectsWrapper]);
            expect(panel.isHidden(panel.loadStatusElement)).toBe(false);

        });

        it('given the recipe, draws the help section first and no toolbar row (#548), the one card the dropdown chose, and acknowledges the draw', () => {

            const panel = renderFixtureRecipe();

            expect(panel.cockpitBodyElement.children[0].classList.contains('helpSection')).toBe(true);
            expect(panel.findAll(panel.cockpitBodyElement, 'toolbar')).toEqual([]);
            expect(panel.findAll(panel.cockpitBodyElement, 'filterInput')).toEqual([]);

            expect(panel.treeCards()).toHaveLength(1);
            // THE CARD THE DROPDOWN CHOSE IS BUILT WITH THE MODEL (#374); ITS OBJECTS' ROWS WAIT FOR THEIR OWN EXPAND
            expect(panel.shownTreeCards()).toEqual(panel.treeCards());

            const structureElement = panel.tabPanelOf(panel.treeCards()[0], 'treeStructure');
            // THE TREECIPE TAB OPENS WITH ITS HEADER -- THE ORG PICKER AND THE TREE'S ACTIONS (#255) -- THEN ITS SEARCH BOX
            expect(structureElement.children[0].classList.contains('treecipeHeader')).toBe(true);
            expect(structureElement.children[1].classList.contains('tabSearch')).toBe(true);
            expect(panel.findAll(structureElement, 'tabMatchCount')[0].textContent).toBe('7 fields');

            expect(panel.objectElements().map(panel.objectNameOf)).toEqual(['Account', 'Contact']);
            expect(panel.objectElements().map(panel.objectCountOf)).toEqual(['5 fields', '2 fields']);
            expect(panel.objectElements().every(objectElement => panel.isHidden(panel.objectBodyOf(objectElement)))).toBe(true);
            expect(panel.findAll(panel.cockpitBodyElement, 'treeField')).toEqual([]);

            expect(panel.findAll(panel.cockpitBodyElement, 'notice').map(notice => notice.textContent)).toEqual([
                '1 field entry in the objects wrapper had no field api name and is not shown.'
            ]);
            expect(panel.postedHostMessages).toContainEqual({ command: 'rendered', renderSequence: 1 });
            expect(panel.isHidden(panel.loadStatusElement)).toBe(true);

        });

        it('given an object is expanded, builds its rows with each field\'s type, controlling field and faker expression', () => {

            const panel = renderFixtureRecipe();
            panel.expandAllTrees();
            const [accountElement] = panel.objectElements();

            panel.expandObject(accountElement);

            expect(panel.isHidden(panel.objectBodyOf(accountElement))).toBe(false);
            expect(panel.visibleFieldNamesOf(accountElement)).toEqual(['Name', 'Industry', 'Industry_Group__c', 'Number_of_Contacts__c', 'Legacy_Code__c']);

            const industryGroupRow = panel.fieldRowNamed(accountElement, 'Industry_Group__c');
            expect(panel.findAll(industryGroupRow, 'fieldType')[0].textContent).toBe('Picklist');
            expect(panel.findAll(industryGroupRow, 'controllingField')[0].textContent).toBe('controlled by Industry');
            expect(panel.findAll(industryGroupRow, 'expression')[0].textContent).toContain("when: ${{ Industry == 'Agriculture' }}");

            expect(panel.findAll(panel.fieldRowNamed(accountElement, 'Name'), 'recipeFileOnly')).toHaveLength(1);

        });

        // AN OBJECT WITH NO MATCH IS HIDDEN, HEADER INCLUDED (#762); THE TAB'S COUNT SAYS A FILTER DID IT
        it('given a filter, narrows fields live and hides an object with no match', () => {

            const panel = renderFixtureRecipe();
            panel.expandAllTrees();

            panel.typeIntoFilter('industry');

            const [accountElement, contactElement] = panel.objectElements();

            expect(panel.isHidden(panel.objectBodyOf(accountElement))).toBe(false);
            expect(panel.visibleFieldNamesOf(accountElement)).toEqual(['Industry', 'Industry_Group__c']);
            expect(panel.objectCountOf(accountElement)).toBe('2 of 5 fields');

            expect(panel.isHidden(contactElement)).toBe(true);

            expect(panel.findAll(panel.cockpitBodyElement, 'tabMatchCount')[0].textContent).toBe('2 of 7 fields');

        });

        it('given a filter naming an object, shows all of that object\'s fields', () => {

            const panel = renderFixtureRecipe();
            panel.expandAllTrees();

            panel.typeIntoFilter('  CONTACT ');

            const [, contactElement] = panel.objectElements();
            expect(panel.visibleFieldNamesOf(contactElement)).toEqual(['LastName', 'AccountId']);
            expect(panel.objectCountOf(contactElement)).toBe('2 fields');

        });

        it('matches a field by its faker expression, which the row draws', () => {

            const panel = renderFixtureRecipe();
            panel.expandAllTrees();

            panel.typeIntoFilter('random_number');

            const [accountElement] = panel.objectElements();
            expect(panel.visibleFieldNamesOf(accountElement)).toEqual(['Number_of_Contacts__c']);
            expect(panel.findAll(panel.fieldRowNamed(accountElement, 'Number_of_Contacts__c'), 'expression')[0].textContent).toContain('random_number');

        });

        it('given the filter is cleared, shows every field and puts back the objects the reader had open', () => {

            const panel = renderFixtureRecipe();
            panel.expandAllTrees();
            const [accountElement, contactElement] = panel.objectElements();

            panel.expandObject(contactElement);
            panel.typeIntoFilter('industry');
            expect(panel.isHidden(panel.objectBodyOf(contactElement))).toBe(true);

            panel.typeIntoFilter('');

            expect(panel.isHidden(panel.objectBodyOf(accountElement))).toBe(true);
            expect(panel.isHidden(panel.objectBodyOf(contactElement))).toBe(false);
            expect(panel.objectCountOf(accountElement)).toBe('5 fields');
            expect(panel.findAll(accountElement, 'treeField').every((fieldElement: any) => !panel.isHidden(fieldElement))).toBe(true);

        });

        const buildOneTreeRecipe = (objects: any[]) => buildRecipeViewModel({
            objects: objects,
            trees: [{ treeKey: 'Wide-thru-Narrow', title: 'Wide-thru-Narrow', folderName: 'Wide-thru-Narrow', fieldCount: 0,
                objects: objects.map(objectViewModel => ({ objectApiName: objectViewModel.objectApiName, parentLookups: [] })) }]
        });

        // WHAT A KEYSTROKE COSTS IS BOUNDED BY WHAT IT EXPANDS, NOT BY WHAT IT MATCHES
        it('expands at most the auto-expand limit of matching objects, and leaves the rest collapsed with their counts', () => {

            const manyObjects = Array.from({ length: RECIPE_COCKPIT_AUTO_EXPAND_OBJECT_LIMIT + 5 }, (unusedValue, objectIndex) => ({
                objectApiName: `Object${objectIndex}__c`,
                recipeFilePath: '',
                fields: [{ fieldApiName: 'Shared__c', fieldLabel: '', fieldType: 'Text', fieldTypeWithSize: 'Text', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false }]
            }));

            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', recipe: buildOneTreeRecipe(manyObjects) });
            panel.expandAllTrees();

            panel.typeIntoFilter('shared');

            const expandedObjectElements = panel.objectElements().filter(objectElement => !panel.isHidden(panel.objectBodyOf(objectElement)));
            expect(expandedObjectElements).toHaveLength(RECIPE_COCKPIT_AUTO_EXPAND_OBJECT_LIMIT);
            expect(panel.objectCountOf(panel.objectElements()[RECIPE_COCKPIT_AUTO_EXPAND_OBJECT_LIMIT])).toBe('1 of 1 field');

        });

        /*
            An expand builds every row of the object, so the object limit alone lets 25 wide objects
            build 20,000 rows on one keystroke. The first match always opens, however wide.
        */
        it('stops opening objects once the next would pass the row budget, and always opens the first', () => {

            const buildWideObject = (objectApiName: string, fieldCount: number) => ({
                objectApiName: objectApiName,
                recipeFilePath: '',
                fields: Array.from({ length: fieldCount }, (unusedValue, fieldIndex) => ({
                    fieldApiName: `Shared_${fieldIndex}__c`, fieldLabel: '', fieldType: 'Text', fieldTypeWithSize: 'Text', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false
                }))
            });

            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', renderSequence: 1, recipe: buildOneTreeRecipe([
                buildWideObject('Widest__c', RECIPE_COCKPIT_AUTO_EXPAND_ROW_BUDGET + 1),
                buildWideObject('Narrow__c', 1),
                buildWideObject('AlsoNarrow__c', 1)
            ]) });
            panel.expandAllTrees();

            panel.typeIntoFilter('shared');

            expect(panel.objectElements().map(objectElement => !panel.isHidden(panel.objectBodyOf(objectElement)))).toEqual([true, false, false]);
            expect(panel.objectCountOf(panel.objectElements()[1])).toBe('1 of 1 field');

        });

        it('given an object name or a field\'s yml link is clicked, asks the host to open that line of the recipe file', () => {

            const panel = renderFixtureRecipe();
            panel.expandAllTrees();
            const [accountElement] = panel.objectElements();

            panel.findAll(accountElement, 'treeObjectName')[0].dispatch('click');
            panel.expandObject(accountElement);
            panel.findAll(panel.fieldRowNamed(accountElement, 'Industry'), 'treeFieldSource')[0].dispatch('click');

            expect(panel.postedHostMessages).toContainEqual({ command: 'openSource', filePath: LATEST_RECIPE_FILE_PATH, lineNumber: 7 });
            expect(panel.postedHostMessages).toContainEqual({ command: 'openSource', filePath: LATEST_RECIPE_FILE_PATH, lineNumber: 12 });

        });

        it('offers nothing to click for a field the recipe file does not carry', () => {

            const panel = renderFixtureRecipe();
            panel.expandAllTrees();
            const [accountElement] = panel.objectElements();

            panel.expandObject(accountElement);
            const legacyCodeRow = panel.fieldRowNamed(accountElement, 'Legacy_Code__c');

            expect(panel.findAll(legacyCodeRow, 'treeFieldSource')).toEqual([]);
            expect(panel.findAll(legacyCodeRow, 'sourceLink')).toEqual([]);

        });

        it('offers every run in a selector, the loaded one selected, and asks the host for the one chosen', () => {

            const panel = renderFixtureRecipe();
            const runSelectElement = panel.findAll(panel.cockpitBodyElement, 'runSelect')[0];

            expect(runSelectElement.children.map((runOption: any) => [runOption.value, runOption.selected])).toEqual([
                [LATEST_RUN_FOLDER_NAME, true],
                [FAKER_JS_RUN_FOLDER_NAME, false]
            ]);

            runSelectElement.value = FAKER_JS_RUN_FOLDER_NAME;
            runSelectElement.dispatch('change');

            expect(panel.postedHostMessages).toContainEqual({ command: 'selectRun', runFolderName: FAKER_JS_RUN_FOLDER_NAME });

        });

        // #533: THE RUN, THE SEARCH AND THE TREECIPE DROPDOWN READ TOP TO BOTTOM AS ONE SET OF CHOICES
        it('draws the run selector first in the Treecipes section, above the search and the Treecipe dropdown, and no toolbar row (#548)', () => {

            const panel = renderFixtureRecipe();
            const [treecipesControlsElement] = panel.findAll(panel.cockpitBodyElement, 'treecipesControls');

            expect(treecipesControlsElement.children.map((childElement: any) => childElement.className.split(' ')[0])).toEqual([
                'runPicker', 'treecipesSearch', 'treecipesSearchResults', 'treePicker', 'treePickerObjects'
            ]);
            expect(panel.findAll(panel.cockpitBodyElement, 'runSelect')).toHaveLength(1);
            expect(panel.findAll(panel.cockpitBodyElement, 'toolbar')).toEqual([]);

        });

        it('names the run selector with a visible label tied to it, to its left', () => {

            const panel = renderFixtureRecipe();
            const [runPickerElement] = panel.findAll(panel.cockpitBodyElement, 'runPicker');
            const [labelElement, runSelectElement] = runPickerElement.children;

            expect(labelElement.tagName).toBe('label');
            expect(labelElement.textContent).toBe(RECIPE_COCKPIT_RUN_PICKER_LABEL);
            expect(RECIPE_COCKPIT_RUN_PICKER_LABEL).toBe('Select Generated Treecipe runs by date:');
            expect(runSelectElement.className).toBe('runSelect');
            expect(labelElement.attributes.for).toBe(runSelectElement.attributes.id);
            expect(runSelectElement.attributes.id).toBe('runSelect');

        });

        it('lets the run selector take the rest of its row and wrap under its label in a narrow panel', () => {

            const styleSheet = RecipeCockpitShell.buildWebviewShellHtml('testNonce');

            expect(styleSheet).toMatch(/\.runPicker \{[^}]*flex-wrap: wrap/);
            expect(styleSheet).toMatch(/\.runSelect \{[^}]*flex: 1 1 12rem; min-width: 0; max-width: 100%/);

        });

        it('given a run with objects and no trees, keeps the run selector above the notice, with no Treecipes section', () => {

            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', renderSequence: 1, recipe: buildRecipeViewModel({
                objects: [{ objectApiName: 'Lead', recipeFilePath: '', fields: [] }]
            }) });

            const bodyClassNames = panel.cockpitBodyElement.children.map((childElement: any) => childElement.className.split(' ')[0]);
            expect(panel.findAll(panel.cockpitBodyElement, 'treecipesControls')).toEqual([]);
            expect(bodyClassNames.indexOf('runPicker')).toBeGreaterThan(-1);
            expect(bodyClassNames.indexOf('runPicker')).toBeLessThan(bodyClassNames.indexOf('treesView'));

        });

        it('given no generated run, shows the empty state naming Generate Treecipe, no search box and no org picker', () => {

            const panel = runPanelScript();

            panel.postToPanel({ command: 'recipeData', recipe: RecipeCockpitModelBuild.buildRecipeViewModel(path.join(MOCK_WORKSPACE_ROOT, 'doesNotExist')) });

            expect(panel.findAll(panel.cockpitBodyElement, 'emptyState')[0].textContent).toBe(RECIPE_COCKPIT_NO_RUN_MESSAGE);
            expect(panel.findAll(panel.cockpitBodyElement, 'tabSearchInput')).toEqual([]);
            expect(panel.findAll(panel.cockpitBodyElement, 'dataOrgControls')).toEqual([]);
            expect(panel.findAll(panel.cockpitBodyElement, 'runSelect')).toEqual([]);

        });

        it('given no generated run, offers Generate Treecipe, which disables itself and asks the host once', () => {

            const panel = runPanelScript();

            panel.postToPanel({ command: 'recipeData', recipe: RecipeCockpitModelBuild.buildRecipeViewModel(path.join(MOCK_WORKSPACE_ROOT, 'doesNotExist')) });

            const [generateButton] = panel.findAll(panel.cockpitBodyElement, 'generateTreecipe');
            expect(panel.cardTitleOf(generateButton)).toBe(RECIPE_COCKPIT_GENERATE_TREECIPE_ACTION_LABEL);

            generateButton.dispatch('click');

            expect(generateButton.disabled).toBe(true);
            expect(panel.cardTitleOf(generateButton)).toBe(RECIPE_COCKPIT_GENERATE_TREECIPE_RUNNING_LABEL);
            expect(panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'generateTreecipe')).toEqual([{ command: 'generateTreecipe' }]);

            // THE HOST'S RELOAD REDRAWS THE BODY, AND WITH STILL NO RUN THE BUTTON COMES BACK PRESSABLE
            panel.postToPanel({ command: 'recipeData', recipe: RecipeCockpitModelBuild.buildRecipeViewModel(path.join(MOCK_WORKSPACE_ROOT, 'doesNotExist')) });

            const [redrawnButton] = panel.findAll(panel.cockpitBodyElement, 'generateTreecipe');
            expect(redrawnButton.disabled).toBeFalsy();
            expect(panel.cardTitleOf(redrawnButton)).toBe(RECIPE_COCKPIT_GENERATE_TREECIPE_ACTION_LABEL);

        });

        it('given a run, or a run that could not be read, offers no Generate Treecipe', () => {

            const fixturePanel = renderFixtureRecipe();
            expect(fixturePanel.findAll(fixturePanel.cockpitBodyElement, 'generateTreecipe')).toEqual([]);

            const unreadablePanel = runPanelScript();
            unreadablePanel.postToPanel({ command: 'recipeData', recipe: buildRecipeViewModel({ emptyStateMessage: 'could not be read' }) });
            expect(unreadablePanel.findAll(unreadablePanel.cockpitBodyElement, 'generateTreecipe')).toEqual([]);

        });

        it('given a run that could not be read, keeps the run selector so another run can be chosen', () => {

            const panel = runPanelScript();

            panel.postToPanel({ command: 'recipeData', recipe: buildRecipeViewModel({ emptyStateMessage: 'could not be read' }) });

            expect(panel.findAll(panel.cockpitBodyElement, 'runSelect')).toHaveLength(1);
            expect(panel.findAll(panel.cockpitBodyElement, 'emptyState')[0].textContent).toBe('could not be read');

            const bodyClassNames = panel.cockpitBodyElement.children.map((childElement: any) => childElement.className.split(' ')[0]);
            expect(bodyClassNames.indexOf('runPicker')).toBeLessThan(bodyClassNames.indexOf('emptyState'));

        });

        // A PARTIAL PAGE IS AN ARBITRARY PREFIX OF THE MODEL, NOT A SMALLER CORRECT ANSWER
        it('given a model it cannot draw, replaces the body with a failure notice and reports the failure', () => {

            const panel = runPanelScript();

            panel.postToPanel({ command: 'recipeData', recipe: buildRecipeViewModel({
                objects: [{ objectApiName: 'Account' } as any],
                trees: [{ treeKey: 'Account-ONLY', title: 'Account-ONLY', folderName: 'Account-ONLY', fieldCount: 0, objects: [{ objectApiName: 'Account', parentLookups: [] }] }]
            }) });

            expect(panel.findAll(panel.cockpitBodyElement, 'treeCard')).toEqual([]);
            expect(panel.findAll(panel.cockpitBodyElement, 'emptyState')[0].textContent).toContain('could not draw');
            expect(panel.postedHostMessages.map(hostMessage => hostMessage.command)).not.toContain('rendered');
            expect(panel.postedHostMessages).toContainEqual(expect.objectContaining({ command: 'renderFailed', phase: 'render' }));
            // THE LINE STAYS, SAYING LOADING STOPPED -- CLEARING IT WOULD READ AS A FINISHED LOAD
            expect(panel.loadStatusText()).toEqual([RECIPE_COCKPIT_LOAD_NOT_DRAWN_MESSAGE]);
            expect(panel.isHidden(panel.findAll(panel.loadStatusElement, 'loadProgressRing')[0])).toBe(true);
            expect(panel.isHidden(panel.loadStatusElement)).toBe(false);

        });

        it('given a throw outside the render, reports it as a runtime failure', () => {

            const panel = runPanelScript();

            panel.raiseWindowError({ message: 'lazy expand broke', type: 'error', error: { stack: 'at ensureObjectBodyBuilt' } });

            expect(panel.postedHostMessages).toContainEqual({
                command: 'renderFailed',
                phase: 'runtime',
                message: 'lazy expand broke',
                stack: 'at ensureObjectBodyBuilt'
            });

        });

        it('given a run fails to load, puts the selector back on the run whose rows are still on screen', () => {

            const panel = renderFixtureRecipe();
            const runSelectElement = panel.findAll(panel.cockpitBodyElement, 'runSelect')[0];

            runSelectElement.value = FAKER_JS_RUN_FOLDER_NAME;
            runSelectElement.dispatch('change');
            panel.postToPanel({ command: 'loadFailed', message: 'The Recipe Cockpit could not finish loading: EIO' });

            expect(runSelectElement.value).toBe(LATEST_RUN_FOLDER_NAME);

        });

        it('given the load failed, says so in the status line', () => {

            const panel = runPanelScript();

            panel.postToPanel({ command: 'loadFailed', message: 'The Recipe Cockpit could not finish loading: disk' });

            expect(panel.loadStatusText()).toEqual(['The Recipe Cockpit could not finish loading: disk']);
            expect(panel.loadStatusElement.classList.contains('failed')).toBe(true);

        });

        it('given an unrecognized message or nothing at all, changes nothing', () => {

            const panel = runPanelScript();

            panel.postToPanel({ command: 'renderModel' });
            panel.postToPanel(undefined);

            expect(panel.loadStatusText()).toEqual([RECIPE_COCKPIT_PENDING_ACKNOWLEDGEMENT]);
            expect(panel.cockpitBodyElement.children).toEqual([]);

        });

    });

    describe('tree history', () => {

        const LEAD_TREE_KEY = 'Lead-ONLY';
        const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';

        const loadHistoryRecipe = (runFolderName?: string) => RecipeCockpitModelBuild.loadRecipeRunByRuns(
            RecipeCockpitModelBuild.findGeneratedRecipeRuns(HISTORY_GENERATED_RECIPES_PATH),
            HISTORY_WORKSPACE_ROOT,
            runFolderName
        );

        const datasetListing = (datasetFolderName: string, source: Partial<IDatasetSourceReadResult>): IDatasetListing => ({
            datasetFolderName: datasetFolderName,
            datasetFolderPath: `/workspace/treecipe/FakeDataSets/${datasetFolderName}`,
            folderNameDetail: DatasetSourceService.parseDatasetFolderName(datasetFolderName),
            source: { status: 'linked', basis: 'recorded', recipeRunFolderName: null, recipeTreeFolderName: null, reason: '', ...source }
        });

        // DatasetSourceService REPEATS THE NAME TO STAY fs-AND-path-ONLY, SO THE TWO ARE HELD TOGETHER HERE
        it('reads legacy record counts from the folder Run Faker by Recipe writes them to', () => {

            expect(DATASET_COLLECTIONS_API_FOLDER_NAME).toBe(ConfigurationService.getDatasetFilesForCollectionsApiFolderName());

        });

        describe('groupTreeHistories, tested pure', () => {

            const KNOWN_RUNS = [
                { runFolderName: 'recipe-2026-09-01T00-00-00', treeFolderNames: ['Lead-ONLY'] },
                { runFolderName: 'recipe-2026-09-20T10-00-00', treeFolderNames: ['Account-thru-Contact', 'Lead-ONLY'] },
                { runFolderName: 'recipe-fakerjs-2026-09-10T00-00-00', treeFolderNames: ['Lead-ONLY'] }
            ];
            const TREES = [
                { treeKey: 'Account-thru-Contact', folderName: 'Account-thru-Contact' },
                { treeKey: 'Lead-ONLY', folderName: 'Lead-ONLY' },
                { treeKey: 'not-a-folder', folderName: 'recipe-loose.yml' },
                { treeKey: '', folderName: '' }
            ];

            it('lists every run carrying the tree\'s folder, newest first by timestamp rather than by name, marking the current one', () => {

                const { historiesByTreeKey } = RecipeCockpitTreeHistory.groupTreeHistories(KNOWN_RUNS, [], TREES, 'recipe-2026-09-20T10-00-00');

                expect(historiesByTreeKey.get('Lead-ONLY').versions).toEqual([
                    { runFolderName: 'recipe-2026-09-20T10-00-00', generatedAtLabel: '2026-09-20 10:00:00 UTC', fakerService: 'snowfakery', isCurrent: true },
                    { runFolderName: 'recipe-fakerjs-2026-09-10T00-00-00', generatedAtLabel: '2026-09-10 00:00:00 UTC', fakerService: 'faker-js', isCurrent: false },
                    { runFolderName: 'recipe-2026-09-01T00-00-00', generatedAtLabel: '2026-09-01 00:00:00 UTC', fakerService: 'snowfakery', isCurrent: false }
                ]);
                expect(historiesByTreeKey.get('Account-thru-Contact').versions.map(version => version.runFolderName)).toEqual(['recipe-2026-09-20T10-00-00']);

            });

            it('orders runs of the same second by name, and data sets of the same second by suffix and then name', () => {

                const { historiesByTreeKey } = RecipeCockpitTreeHistory.groupTreeHistories(
                    [
                        { runFolderName: 'recipe-fakerjs-2026-09-20T10-00-00', treeFolderNames: ['Lead-ONLY'] },
                        { runFolderName: 'recipe-2026-09-20T10-00-00', treeFolderNames: ['Lead-ONLY'] }
                    ],
                    [
                        datasetListing('dataset-fakerjs-2026-09-21T00-00-00', { recipeRunFolderName: 'recipe-2026-09-20T10-00-00', recipeTreeFolderName: 'Lead-ONLY' }),
                        datasetListing('dataset-2026-09-21T00-00-00', { recipeRunFolderName: 'recipe-2026-09-20T10-00-00', recipeTreeFolderName: 'Lead-ONLY' })
                    ],
                    [{ treeKey: 'Lead-ONLY', folderName: 'Lead-ONLY' }],
                    'recipe-2026-09-20T10-00-00'
                );

                expect(historiesByTreeKey.get('Lead-ONLY').versions.map(version => version.runFolderName)).toEqual(['recipe-2026-09-20T10-00-00', 'recipe-fakerjs-2026-09-20T10-00-00']);
                expect(historiesByTreeKey.get('Lead-ONLY').datasets.map(dataset => dataset.datasetFolderName)).toEqual(['dataset-2026-09-21T00-00-00', 'dataset-fakerjs-2026-09-21T00-00-00']);

            });

            it('labels a folder name with no timestamp as itself, and finds no recipe in a folder that is not there or holds two', () => {

                expect(RecipeCockpitTreeHistory.formatTimestampLabel('latest')).toBe('latest');
                expect(RecipeCockpitTreeHistory.findTreeRecipeFilePath(path.join(HISTORY_GENERATED_RECIPES_PATH, 'missing'))).toBeUndefined();
                expect(RecipeCockpitTreeHistory.findTreeRecipeFilePath(path.join(MOCK_GENERATED_RECIPES_PATH, LATEST_RUN_FOLDER_NAME))).toBeUndefined();

            });

            it('gives every card of a repeated folder the same data sets, and words a single unmatched data set in the singular', () => {

                const { historiesByTreeKey } = RecipeCockpitTreeHistory.groupTreeHistories(
                    KNOWN_RUNS,
                    [datasetListing('dataset-2026-09-21T00-00-00', { recipeRunFolderName: 'recipe-2026-09-20T10-00-00', recipeTreeFolderName: 'Lead-ONLY' })],
                    [{ treeKey: 'Lead-ONLY', folderName: 'Lead-ONLY' }, { treeKey: 'Lead-ONLY#2', folderName: 'Lead-ONLY' }],
                    'recipe-2026-09-20T10-00-00'
                );

                expect(historiesByTreeKey.get('Lead-ONLY#2').datasets).toEqual(historiesByTreeKey.get('Lead-ONLY').datasets);
                expect(historiesByTreeKey.get('Lead-ONLY#2').datasets).toHaveLength(1);
                expect(RecipeCockpitTreeHistory.buildUnmatchedDatasetsNotice(1)).toBe('1 data set couldn\'t be matched to a recipe tree.');

            });

            it('holds only data set folders and Run Faker recipes on the host, with no version summary or diff targets (#265)', () => {

                const { targets } = RecipeCockpitTreeHistory.buildTreeHistories(
                    HISTORY_GENERATED_RECIPES_PATH,
                    path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'FakeDataSets'),
                    HISTORY_WORKSPACE_ROOT,
                    HISTORY_CURRENT_RUN,
                    [{ treeKey: 'Lead-ONLY', folderName: 'Lead-ONLY' }]
                );

                expect(Object.keys(targets).sort()).toEqual(['datasetFolderPathsByName', 'insertResultsFilePathsByDatasetFolderName', 'runFakerRecipeFilePathsByTreeKey']);
                expect(targets.runFakerRecipeFilePathsByTreeKey.get('Lead-ONLY')).toContain(HISTORY_CURRENT_RUN);

            });

            it('gives no history to a card with no tree folder in the run on screen', () => {

                const { historiesByTreeKey } = RecipeCockpitTreeHistory.groupTreeHistories(KNOWN_RUNS, [], TREES, 'recipe-2026-09-01T00-00-00');

                expect([...historiesByTreeKey.keys()]).toEqual(['Lead-ONLY']);

            });

            it('places each data set under its tree newest first, collision suffix included, with its version or none, and counts the rest as unmatched', () => {

                const { historiesByTreeKey, unmatchedDatasetCount } = RecipeCockpitTreeHistory.groupTreeHistories(KNOWN_RUNS, [
                    datasetListing('dataset-2026-09-21T00-00-00', { recipeRunFolderName: 'recipe-2026-09-20T10-00-00', recipeTreeFolderName: 'Lead-ONLY' }),
                    datasetListing('dataset-2026-09-21T00-00-00-2', { recipeRunFolderName: 'recipe-2026-09-20T10-00-00', recipeTreeFolderName: 'Lead-ONLY' }),
                    datasetListing('dataset-fakerjs-2026-09-11T00-00-00', { recipeRunFolderName: 'recipe-fakerjs-2026-09-10T00-00-00', recipeTreeFolderName: 'Lead-ONLY' }),
                    datasetListing('dataset-2026-09-15T00-00-00', { status: 'unknown', treeFolderNameHint: 'Lead-ONLY' }),
                    datasetListing('dataset-2026-09-16T00-00-00', { status: 'unknown' }),
                    datasetListing('dataset-2026-09-17T00-00-00', { status: 'linked' }),
                    datasetListing('dataset-2026-09-18T00-00-00', { status: 'unreadable', basis: 'recorded' }),
                    datasetListing('dataset-2026-09-19T00-00-00', { status: 'absent', basis: 'none' }),
                    datasetListing('dataset-2026-09-22T00-00-00', { recipeRunFolderName: 'recipe-2026-08-01T00-00-00', recipeTreeFolderName: 'Opportunity-ONLY' })
                ], TREES, 'recipe-2026-09-20T10-00-00');

                expect(historiesByTreeKey.get('Lead-ONLY').datasets.map(dataset => [dataset.datasetFolderName, dataset.runFolderName])).toEqual([
                    ['dataset-2026-09-21T00-00-00-2', 'recipe-2026-09-20T10-00-00'],
                    ['dataset-2026-09-21T00-00-00', 'recipe-2026-09-20T10-00-00'],
                    ['dataset-2026-09-15T00-00-00', null],
                    ['dataset-fakerjs-2026-09-11T00-00-00', 'recipe-fakerjs-2026-09-10T00-00-00']
                ]);
                expect(historiesByTreeKey.get('Account-thru-Contact').datasets).toEqual([]);
                expect(unmatchedDatasetCount).toBe(5);

            });

            it('carries recorded record counts sorted by object, and leaves a legacy data set\'s to be read on expand', () => {

                const recordedSource = DatasetSourceService.buildDatasetSource(
                    { recipeRunFolderName: 'recipe-2026-09-20T10-00-00', recipeTreeFolderName: 'Lead-ONLY', recipeFileName: 'recipe.yml' },
                    'snowfakery', '2026-09-21T00:00:00.000Z', { Lead: 5, Account: 0 }
                );

                const { historiesByTreeKey } = RecipeCockpitTreeHistory.groupTreeHistories(KNOWN_RUNS, [
                    datasetListing('dataset-2026-09-21T00-00-00', { recipeRunFolderName: 'recipe-2026-09-20T10-00-00', recipeTreeFolderName: 'Lead-ONLY', datasetSource: recordedSource }),
                    datasetListing('dataset-2026-09-02T00-00-00', { basis: 'inferred', recipeRunFolderName: 'recipe-2026-09-01T00-00-00', recipeTreeFolderName: 'Lead-ONLY' })
                ], TREES, 'recipe-2026-09-20T10-00-00');

                expect(historiesByTreeKey.get('Lead-ONLY').datasets.map(dataset => dataset.recordCounts)).toEqual([
                    [{ objectApiName: 'Account', recordCount: 0 }, { objectApiName: 'Lead', recordCount: 5 }],
                    null
                ]);

            });

        });

        describe('loadRecipeRunByRuns, with data sets on disk', () => {

            it('gives each card with a tree folder its versions and data sets, and counts the unmatched data sets in one notice', () => {

                const { recipeViewModel } = loadHistoryRecipe();
                const leadTree = recipeViewModel.trees.find(tree => tree.treeKey === LEAD_TREE_KEY);
                const accountTree = recipeViewModel.trees.find(tree => tree.treeKey === ACCOUNT_TREE_KEY);

                expect(leadTree.history.versions.map(version => [version.runFolderName, version.isCurrent])).toEqual([
                    [HISTORY_CURRENT_RUN, true],
                    ['recipe-fakerjs-2026-09-10T00-00-00', false],
                    ['recipe-2026-09-01T00-00-00', false]
                ]);
                expect(leadTree.history.datasets.map(dataset => [dataset.datasetFolderName, dataset.runFolderName])).toEqual([
                    ['dataset-2026-09-21T00-00-00', HISTORY_CURRENT_RUN],
                    ['dataset-2026-09-15T00-00-00', null],
                    ['dataset-2026-09-02T00-00-00', 'recipe-2026-09-01T00-00-00']
                ]);
                expect(accountTree.history.datasets.map(dataset => dataset.datasetFolderName)).toEqual(['dataset-2026-09-21T00-00-00-2']);
                expect(recipeViewModel.notices).toEqual(['3 data sets couldn\'t be matched to a recipe tree.']);

            });

            it('matches a data set to whichever run is on screen, by the tree it was made from', () => {

                const { recipeViewModel } = loadHistoryRecipe('recipe-2026-09-01T00-00-00');
                const contactTree = recipeViewModel.trees.find(tree => tree.folderName === 'Account-thru-Contact');

                expect(contactTree.history.datasets.map(dataset => dataset.datasetFolderName)).toEqual(['dataset-2026-09-03T00-00-00']);
                expect(contactTree.history.versions.map(version => version.runFolderName)).toEqual(['recipe-2026-09-01T00-00-00']);

            });

            it('keeps every path on the host and posts only names', () => {

                const { recipeViewModel, treeHistoryTargets } = loadHistoryRecipe();

                expect(JSON.stringify(recipeViewModel.trees.map(tree => tree.history))).not.toContain(HISTORY_WORKSPACE_ROOT);
                expect([...treeHistoryTargets.datasetFolderPathsByName.keys()].sort()).toEqual([
                    'dataset-2026-09-02T00-00-00', 'dataset-2026-09-03T00-00-00', 'dataset-2026-09-15T00-00-00', 'dataset-2026-09-16T00-00-00',
                    'dataset-2026-09-17T00-00-00', 'dataset-2026-09-21T00-00-00', 'dataset-2026-09-21T00-00-00-2'
                ]);
                expect([...treeHistoryTargets.runFakerRecipeFilePathsByTreeKey.keys()].sort()).toEqual([ACCOUNT_TREE_KEY, LEAD_TREE_KEY]);

            });

            it('leaves out a data set whose path resolves outside the workspace', () => {

                const realIsPathContainedInWorkspace = SfdxProjectService.isPathContainedInWorkspace.bind(SfdxProjectService);
                jest.spyOn(SfdxProjectService, 'isPathContainedInWorkspace').mockImplementation((candidatePath: string, workspaceRoot: string) => (
                    !candidatePath.includes('dataset-2026-09-21T00-00-00')
                    && realIsPathContainedInWorkspace(candidatePath, workspaceRoot)
                ));

                const { recipeViewModel, treeHistoryTargets } = loadHistoryRecipe();
                const leadTree = recipeViewModel.trees.find(tree => tree.treeKey === LEAD_TREE_KEY);

                expect(leadTree.history.datasets.map(dataset => dataset.datasetFolderName)).not.toContain('dataset-2026-09-21T00-00-00');
                expect(treeHistoryTargets.datasetFolderPathsByName.has('dataset-2026-09-21T00-00-00')).toBe(false);

            });

        });

        describe('routePanelMessage, history actions', () => {

            const buildHistoryPanelState = (isActivated = true): IRecipeCockpitPanelState => {
                const loadedRecipe = loadHistoryRecipe();
                const panelState = RecipeCockpitService.buildInitialPanelState(HISTORY_WORKSPACE_ROOT);
                panelState.recipeDataMessage = { command: 'recipeData', recipe: loadedRecipe.recipeViewModel, renderSequence: 7 };
                panelState.treeHistoryTargets = loadedRecipe.treeHistoryTargets;
                panelState.pendingTreeHistoryAllowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(loadedRecipe.recipeViewModel);
                if ( isActivated ) {
                    panelState.treeHistoryAllowLists = panelState.pendingTreeHistoryAllowLists;
                }
                return panelState;
            };

            it('builds each allow-list from the rendered histories, with only legacy data sets countable', () => {

                const allowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(loadHistoryRecipe().recipeViewModel);

                expect(allowLists).not.toHaveProperty('summaryTreeKeys');
                expect(allowLists).not.toHaveProperty('diffKeys');
                expect([...allowLists.countableDatasetFolderNames]).toEqual(['dataset-2026-09-02T00-00-00']);
                expect([...allowLists.openableDatasetFolderNames].sort()).toEqual([
                    'dataset-2026-09-02T00-00-00', 'dataset-2026-09-15T00-00-00', 'dataset-2026-09-21T00-00-00', 'dataset-2026-09-21T00-00-00-2'
                ]);
                expect(allowLists.insertableDatasetFolderNames).toEqual(allowLists.openableDatasetFolderNames);

            });

            it('offers nothing from a card that has no history', () => {

                const { recipeViewModel } = loadHistoryRecipe();
                recipeViewModel.trees.forEach(tree => { delete tree.history; });

                const allowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(recipeViewModel);

                expect([allowLists.openableDatasetFolderNames, allowLists.insertableDatasetFolderNames, allowLists.countableDatasetFolderNames].map(allowList => allowList.size))
                    .toEqual([0, 0, 0]);

            });

            it('answers nothing for an allow-listed name the host holds no target for', () => {

                const panelState = buildHistoryPanelState();
                panelState.treeHistoryTargets = RecipeCockpitTreeHistory.buildEmptyTargets();

                [
                    { command: 'loadDatasetRecordCounts', datasetFolderName: 'dataset-2026-09-02T00-00-00' },
                    { command: 'openDataset', datasetFolderName: 'dataset-2026-09-21T00-00-00' }
                ].forEach(panelMessage => expect(RecipeCockpitService.routePanelMessage(panelMessage, panelState)).toBeUndefined());

            });

            it('routes every history action only once the model is confirmed drawn', () => {

                const panelState = buildHistoryPanelState(false);

                [
                    { command: 'loadDatasetRecordCounts', datasetFolderName: 'dataset-2026-09-02T00-00-00' },
                    { command: 'openDataset', datasetFolderName: 'dataset-2026-09-21T00-00-00' },
                    { command: 'insertDataset', datasetFolderName: 'dataset-2026-09-21T00-00-00' }
                ].forEach(panelMessage => expect(RecipeCockpitService.routePanelMessage(panelMessage, panelState)).toBeUndefined());

            });

            it('resolves a posted name through the host\'s own map, never a posted path', () => {

                const panelState = buildHistoryPanelState();
                const datasetFolderPath = path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'FakeDataSets', 'dataset-2026-09-21T00-00-00');

                expect(RecipeCockpitService.routePanelMessage({ command: 'openDataset', datasetFolderName: 'dataset-2026-09-21T00-00-00', filePath: '/etc' }, panelState))
                    .toEqual({ kind: 'openDataset', datasetFolderName: 'dataset-2026-09-21T00-00-00', datasetFolderPath: datasetFolderPath });
                panelState.dataOrgObjectApiNames = new Set(['Lead']);
                expect(RecipeCockpitService.routePanelMessage({ command: 'insertDataset', datasetFolderName: 'dataset-2026-09-21T00-00-00', treeKey: LEAD_TREE_KEY, tab: 'datasets', filePath: '/etc' }, panelState))
                    .toEqual({ kind: 'insertDataset', datasetFolderName: 'dataset-2026-09-21T00-00-00', datasetFolderPath: datasetFolderPath, isOrgToPrompt: true, focusTree: { treeKey: LEAD_TREE_KEY, tab: 'datasets' } });
                expect(RecipeCockpitService.routePanelMessage({ command: 'loadDatasetRecordCounts', datasetFolderName: 'dataset-2026-09-02T00-00-00' }, panelState))
                    .toEqual({ kind: 'loadDatasetRecordCounts', datasetFolderName: 'dataset-2026-09-02T00-00-00', datasetFolderPath: path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'FakeDataSets', 'dataset-2026-09-02T00-00-00'), renderSequence: 7 });

            });

            describe('a data set\'s Insert… against the Target Org Manager selection (#541)', () => {

                const DATASET_FOLDER_NAME = 'dataset-2026-09-21T00-00-00';
                const SANDBOX_ORG = { targetOrgIdentifier: 'qa', alias: 'qa', username: 'qa@example.com' };
                const PRODUCTION_ORG = { targetOrgIdentifier: 'prod', alias: 'prod', username: 'prod@example.com' };

                const buildSelectedPanelState = (isSandbox: boolean | 'unanswered' = true): IRecipeCockpitPanelState => {
                    const panelState = buildHistoryPanelState();
                    panelState.dataOrgObjectApiNames = new Set(['Lead']);
                    panelState.dataOrgDetails = [PRODUCTION_ORG, SANDBOX_ORG];
                    panelState.dataOrgSelection = {
                        orgIndex: 1,
                        orgDetail: SANDBOX_ORG,
                        requestSequence: 3,
                        ...( isSandbox === 'unanswered' ? {} : { orgTypeDetail: { isSandbox: isSandbox, organizationType: isSandbox ? 'Developer Edition' : 'Enterprise Edition' } } )
                    };
                    return panelState;
                };
                const datasetFolderPath = path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'FakeDataSets', DATASET_FOLDER_NAME);

                it('inserts into the selection the panel names by index, and asks for no org', () => {

                    expect(RecipeCockpitService.routePanelMessage({ command: 'insertDataset', datasetFolderName: DATASET_FOLDER_NAME, orgIndex: 1 }, buildSelectedPanelState()))
                        .toEqual({ kind: 'insertDataset', datasetFolderName: DATASET_FOLDER_NAME, datasetFolderPath: datasetFolderPath, isOrgToPrompt: false });

                });

                it('refuses an index that is not the selection, names another username, is not an integer, or is missing while an org is selected', () => {

                    const renamedPanelState = buildSelectedPanelState();
                    renamedPanelState.dataOrgDetails = [PRODUCTION_ORG, { targetOrgIdentifier: 'qa', alias: 'qa', username: 'other@example.com' }];

                    [
                        [{ orgIndex: 0 }, buildSelectedPanelState()],
                        [{ orgIndex: 1.5 }, buildSelectedPanelState()],
                        [{ orgIndex: '1' }, buildSelectedPanelState()],
                        [{}, buildSelectedPanelState()],
                        [{ orgIndex: 1 }, renamedPanelState]
                    ].forEach(([orgPart, panelState]) => expect(RecipeCockpitService.routePanelMessage({ command: 'insertDataset', datasetFolderName: DATASET_FOLDER_NAME, ...orgPart }, panelState as IRecipeCockpitPanelState))
                        .toEqual({ kind: 'refuseDatasetInsert', refusalText: RECIPE_COCKPIT_DATASET_INSERT_SELECTION_CHANGED_REFUSAL }));

                });

                it('refuses a selection that answered it is not a sandbox, or has not answered yet', () => {

                    ([false, 'unanswered'] as const).forEach(isSandbox => expect(RecipeCockpitService.routePanelMessage({ command: 'insertDataset', datasetFolderName: DATASET_FOLDER_NAME, orgIndex: 1 }, buildSelectedPanelState(isSandbox)))
                        .toEqual({ kind: 'refuseDatasetInsert', refusalText: RECIPE_COCKPIT_DATASET_INSERT_NOT_SANDBOX_REFUSAL }));

                });

                it('refuses while a run holds the selection, and answers a click during an insert with the running insert\'s state', () => {

                    const holds: Array<(panelState: IRecipeCockpitPanelState) => void> = [
                        panelState => { panelState.scratchOrgStateMessage = { command: 'scratchOrgState', isRunning: true }; },
                        panelState => { panelState.permissionSetAssignStateMessage = { command: 'permissionSetAssignState', isRunning: true, treeKey: LEAD_TREE_KEY }; },
                        panelState => { panelState.metadataDeployStateMessage = { command: 'metadataDeployState', isRunning: true, treeKey: LEAD_TREE_KEY, deployKind: 'fields' }; },
                        panelState => { panelState.isOrgPromptOpen = true; },
                        panelState => { panelState.isQueryOrgPromptOpen = true; }
                    ];

                    holds.forEach(hold => {
                        const panelState = buildSelectedPanelState();
                        hold(panelState);
                        expect(RecipeCockpitService.routePanelMessage({ command: 'insertDataset', datasetFolderName: DATASET_FOLDER_NAME, orgIndex: 1 }, panelState))
                            .toEqual({ kind: 'refuseDatasetInsert', refusalText: RECIPE_COCKPIT_DATASET_INSERT_BUSY_REFUSAL });
                    });

                    const insertingPanelState = buildSelectedPanelState();
                    insertingPanelState.insertStateMessage = { command: 'insertState', isRunning: true, treeKey: '', datasetFolderName: 'dataset-2026-09-15T00-00-00' };
                    expect(RecipeCockpitService.routePanelMessage({ command: 'insertDataset', datasetFolderName: DATASET_FOLDER_NAME, orgIndex: 1 }, insertingPanelState))
                        .toEqual({ kind: 'postInsertState', hostMessage: insertingPanelState.insertStateMessage });

                });

                it('answers nothing for a name whose folder the host no longer maps, and refuses an index past the listing', () => {

                    const unmappedPanelState = buildSelectedPanelState();
                    unmappedPanelState.treeHistoryTargets.datasetFolderPathsByName.delete(DATASET_FOLDER_NAME);
                    expect(RecipeCockpitService.routePanelMessage({ command: 'insertDataset', datasetFolderName: DATASET_FOLDER_NAME, orgIndex: 1 }, unmappedPanelState)).toBeUndefined();

                    const shortListPanelState = buildSelectedPanelState();
                    shortListPanelState.dataOrgDetails = [PRODUCTION_ORG];
                    expect(RecipeCockpitService.routePanelMessage({ command: 'insertDataset', datasetFolderName: DATASET_FOLDER_NAME, orgIndex: 1 }, shortListPanelState))
                        .toEqual({ kind: 'refuseDatasetInsert', refusalText: RECIPE_COCKPIT_DATASET_INSERT_SELECTION_CHANGED_REFUSAL });

                });

                it('refuses again in the executor when the selection is gone or is not a sandbox by the time it runs, asking nothing', async () => {

                    const confirmSpy = jest.spyOn(RecipeCockpitService, 'confirmInPanel');
                    const warningSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
                    const insertAction = { kind: 'insertDataset', datasetFolderName: DATASET_FOLDER_NAME, datasetFolderPath: datasetFolderPath, isOrgToPrompt: false };
                    const performDatasetInsert = (panelState: IRecipeCockpitPanelState) =>
                        (RecipeCockpitDatasetsHost as any).performDatasetInsert(RecipeCockpitService, {}, panelState, insertAction, () => true, () => undefined);

                    const unselectedPanelState = buildHistoryPanelState();
                    await expect(performDatasetInsert(unselectedPanelState)).resolves.toBe(false);
                    expect(warningSpy).toHaveBeenLastCalledWith(RECIPE_COCKPIT_DATASET_INSERT_SELECTION_CHANGED_REFUSAL);

                    await expect(performDatasetInsert(buildSelectedPanelState(false))).resolves.toBe(false);
                    expect(warningSpy).toHaveBeenLastCalledWith(RECIPE_COCKPIT_DATASET_INSERT_NOT_SANDBOX_REFUSAL);

                    expect(confirmSpy).not.toHaveBeenCalled();

                });

                it('asks for the org only when none is selected and the drawn model names objects to check', () => {

                    const panelState = buildHistoryPanelState();

                    // NO ORG AND NO OBJECT TO CHECK ONE AGAINST: SAID AS SUCH, NOT AS A CHANGED SELECTION
                    expect(RecipeCockpitService.routePanelMessage({ command: 'insertDataset', datasetFolderName: DATASET_FOLDER_NAME }, panelState))
                        .toEqual({ kind: 'refuseDatasetInsert', refusalText: RECIPE_COCKPIT_DATASET_INSERT_NO_ORG_REFUSAL });

                    panelState.dataOrgObjectApiNames = new Set(['Lead']);
                    expect(RecipeCockpitService.routePanelMessage({ command: 'insertDataset', datasetFolderName: DATASET_FOLDER_NAME, orgIndex: null }, panelState))
                        .toEqual({ kind: 'insertDataset', datasetFolderName: DATASET_FOLDER_NAME, datasetFolderPath: datasetFolderPath, isOrgToPrompt: true });

                });

            });

            describe('what a data set\'s insert confirmation says (#541)', () => {

                const buildContent = (recordCountsByObject: Record<string, number>, unreadableFileNames: string[] = [], customName?: string) =>
                    RecipeCockpitDatasetsHost.buildDatasetInsertConfirmationContent('dataset-2026-09-21T00-00-00', customName, 'qa (qa@example.com)',
                        { isSandbox: true, organizationType: 'Developer Edition' }, { recordCountsByObject, unreadableFileNames });

                it('totals the records, lists each object in name order, and names the data set by its folder', () => {

                    const content = buildContent({ Lead: 3, Account: 2 });

                    expect(content.summary).toEqual(['Insert 5 records from this data set into qa (qa@example.com), parents first.']);
                    expect(content.sections[0]).toEqual({ title: 'Records per object', count: 2, lines: ['  Account: 2', '  Lead: 3'] });
                    expect(content.sections[1].lines[0]).toBe('Data set: dataset-2026-09-21T00-00-00');
                    expect(content.warnings).toEqual(['Cancel on the progress notification deletes every record this insert saved.']);

                });

                it('says "record" for one, warns about a file it could not count, and names the data set by its own name', () => {

                    const content = buildContent({ Lead: 1 }, ['collectionsApi-Broken.json'], 'Smoke test');

                    expect(content.summary).toEqual(['Insert 1 record from this data set into qa (qa@example.com), parents first.']);
                    expect(content.warnings).toContain('These files could not be counted and are inserted as they are: collectionsApi-Broken.json');
                    expect(content.sections[1].lines[0]).toBe('Data set: Smoke test (dataset-2026-09-21T00-00-00)');

                });

                it('finds no row for a data set no card lists', () => {

                    expect((RecipeCockpitDatasetsHost as any).findDatasetEntry(loadHistoryRecipe().recipeViewModel, 'dataset-not-listed')).toBeUndefined();

                });

            });

            it('routes nothing for the removed Previous Versions tab: no summaries, no diff, and no focus on it (#265)', () => {

                const panelState = buildHistoryPanelState();

                expect(RecipeCockpitService.routePanelMessage({ command: 'loadVersionSummaries', treeKey: LEAD_TREE_KEY }, panelState)).toBeUndefined();
                expect(RecipeCockpitService.routePanelMessage({ command: 'diffTreeVersion', treeKey: LEAD_TREE_KEY, runFolderName: 'recipe-2026-09-01T00-00-00' }, panelState)).toBeUndefined();
                expect(RecipeCockpitService.routePanelMessage({ command: 'insertDataset', datasetFolderName: 'dataset-2026-09-21T00-00-00', treeKey: LEAD_TREE_KEY, tab: 'versions' }, panelState))
                    .not.toHaveProperty('focusTree');
                expect(RECIPE_COCKPIT_TREE_TABS).toEqual(['treecipe', 'datasets', 'troubleshooting', 'query', 'updater', 'branches']);

            });

            it('answers nothing for a name the rendered model did not offer, a payload of the wrong type, or a focus it did not draw', () => {

                const panelState = buildHistoryPanelState();

                [
                    { command: 'loadDatasetRecordCounts', datasetFolderName: 'dataset-2026-09-21T00-00-00' },
                    { command: 'loadDatasetRecordCounts', datasetFolderName: 'dataset-2026-09-16T00-00-00' },
                    { command: 'loadDatasetRecordCounts', datasetFolderName: 42 },
                    { command: 'openDataset', datasetFolderName: 'dataset-2026-09-16T00-00-00' },
                    { command: 'openDataset', datasetFolderName: '../../../etc' },
                    { command: 'insertDataset', datasetFolderName: 'dataset-2026-09-17T00-00-00' },
                    { command: 'insertDataset' }
                ].forEach(panelMessage => expect(RecipeCockpitService.routePanelMessage(panelMessage, panelState)).toBeUndefined());

                expect(RecipeCockpitService.routePanelMessage({ command: 'openDataset', datasetFolderName: 'dataset-2026-09-21T00-00-00', treeKey: '__proto__', tab: 'datasets' }, panelState))
                    .not.toHaveProperty('focusTree');
                expect(RecipeCockpitService.routePanelMessage({ command: 'openDataset', datasetFolderName: 'dataset-2026-09-21T00-00-00', treeKey: LEAD_TREE_KEY, tab: 'constructor' }, panelState))
                    .not.toHaveProperty('focusTree');

            });

        });

        describe('routePanelMessage, generateTree (gone since #375)', () => {

            const LEAD_RECIPE_FILE_PATH = path.join(HISTORY_GENERATED_RECIPES_PATH, HISTORY_CURRENT_RUN, 'Lead-ONLY', 'recipe--Lead-ONLY-2026-09-20T10-00-00.yml');

            const buildRunFakerPanelState = (isActivated = true): IRecipeCockpitPanelState => {
                const loadedRecipe = loadHistoryRecipe();
                const panelState = RecipeCockpitService.buildInitialPanelState(HISTORY_WORKSPACE_ROOT);
                panelState.recipeDataMessage = { command: 'recipeData', recipe: loadedRecipe.recipeViewModel, renderSequence: 7 };
                panelState.treeHistoryTargets = loadedRecipe.treeHistoryTargets;
                panelState.pendingTreeHistoryAllowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(loadedRecipe.recipeViewModel);
                if ( isActivated ) {
                    panelState.treeHistoryAllowLists = panelState.pendingTreeHistoryAllowLists;
                }
                return panelState;
            };

            it('names each card\'s recipe FILE for the tooltip, and keeps its path on the host', () => {

                const { recipeViewModel, treeHistoryTargets } = loadHistoryRecipe();

                expect(recipeViewModel.trees.map(tree => [tree.treeKey, tree.runFakerRecipeFileName])).toEqual([
                    [ACCOUNT_TREE_KEY, 'recipe--Account-thru-OtherChildObject__c-2026-09-20T10-00-00.yml'],
                    [LEAD_TREE_KEY, 'recipe--Lead-ONLY-2026-09-20T10-00-00.yml']
                ]);
                expect(treeHistoryTargets.runFakerRecipeFilePathsByTreeKey.get(LEAD_TREE_KEY)).toBe(LEAD_RECIPE_FILE_PATH);
                expect(JSON.stringify(recipeViewModel.trees)).not.toContain(HISTORY_WORKSPACE_ROOT);
                expect(RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(recipeViewModel)).not.toHaveProperty('generatableTreeKeys');

            });

            it('offers no generate button for a tree whose recipe resolves outside the workspace', () => {

                const realIsPathContainedInWorkspace = SfdxProjectService.isPathContainedInWorkspace.bind(SfdxProjectService);
                jest.spyOn(SfdxProjectService, 'isPathContainedInWorkspace').mockImplementation((candidatePath: string, workspaceRoot: string) => (
                    !candidatePath.endsWith('recipe--Lead-ONLY-2026-09-20T10-00-00.yml') && realIsPathContainedInWorkspace(candidatePath, workspaceRoot)
                ));

                const { recipeViewModel, treeHistoryTargets } = loadHistoryRecipe();

                expect(recipeViewModel.trees.find(tree => tree.treeKey === LEAD_TREE_KEY)).not.toHaveProperty('runFakerRecipeFileName');
                expect(treeHistoryTargets.runFakerRecipeFilePathsByTreeKey.has(LEAD_TREE_KEY)).toBe(false);

            });

            // THE CARD NEVER GENERATES ONLY: Run Faker by Recipe IS HOW A TREE IS GENERATED WITHOUT AN INSERT
            it('routes a posted generateTree to nothing, whatever it names, and replays no generate state', () => {

                const panelState = buildRunFakerPanelState();

                [
                    { command: 'generateTree', treeKey: LEAD_TREE_KEY },
                    { command: 'generateTree', treeKey: LEAD_TREE_KEY, filePath: '/etc/passwd' },
                    { command: 'generateTree', treeKey: '__proto__' },
                    { command: 'generateTree' }
                ].forEach(panelMessage => expect(RecipeCockpitService.routePanelMessage(panelMessage, panelState)).toBeUndefined());

                expect(panelState).not.toHaveProperty('generateStateMessages');
                expect(RecipeCockpitService.buildReplayMessages(panelState).map(hostMessage => hostMessage.command)).toEqual(['recipeData']);
                expect(fs.existsSync(LEAD_RECIPE_FILE_PATH)).toBe(true);

            });

        });

        // THE GENERATE-ONLY PATH (#293) REACHED THESE; THE INSERT REACHES THEM ONLY ON THE SUCCESSFUL PATH SINCE #375
        describe('postAddedDataset and listTreeLookupWirings, called directly', () => {

            it('adds no row, and posts nothing, for a data set the model already lists', () => {

                const loadedRecipe = loadHistoryRecipe();
                const panelState = RecipeCockpitService.buildInitialPanelState(HISTORY_WORKSPACE_ROOT);
                panelState.treeHistoryTargets = loadedRecipe.treeHistoryTargets;
                const recipeDataMessage = { command: 'recipeData' as const, recipe: loadedRecipe.recipeViewModel, renderSequence: 3 };
                const listedDatasetFolderName = loadedRecipe.recipeViewModel.trees.flatMap(tree => tree.history?.datasets ?? [])[0].datasetFolderName;
                const fakePanel = { webview: { postMessage: jest.fn() } } as any;

                expect(RecipeCockpitDatasetsHost.postAddedDataset(RecipeCockpitService, fakePanel, panelState, recipeDataMessage, path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'FakeDataSets', listedDatasetFolderName))).toBe(false);
                expect(fakePanel.webview.postMessage).not.toHaveBeenCalled();

            });

            it('reads a card\'s TODO lookups from disk when the load did not hand it the text, and offers none for a file that cannot be read', () => {

                const loadedRecipe = loadHistoryRecipe();
                const accountTree = loadedRecipe.recipeViewModel.trees.find(tree => tree.treeKey === ACCOUNT_TREE_KEY);
                const recipeFilePath = loadedRecipe.treeHistoryTargets.runFakerRecipeFilePathsByTreeKey.get(ACCOUNT_TREE_KEY);

                expect(RecipeCockpitModelBuild.listTreeLookupWirings(recipeFilePath, accountTree, undefined))
                    .toEqual(RecipeCockpitModelBuild.listTreeLookupWirings(recipeFilePath, accountTree, undefined, fs.readFileSync(recipeFilePath, 'utf-8')));
                expect(RecipeCockpitModelBuild.listTreeLookupWirings(path.join(HISTORY_WORKSPACE_ROOT, 'no-such-recipe.yml'), accountTree, undefined)).toEqual([]);

            });

        });

        describe('the panel script, history tabs', () => {

            const renderHistoryRecipe = (renderSequence = 1, focusTree?: any) => {
                const panel = runPanelScript();
                const loadedRecipe = loadHistoryRecipe();
                panel.postToPanel({ command: 'recipeData', recipe: loadedRecipe.recipeViewModel, renderSequence: renderSequence, ...( focusTree ? { focusTree } : {} ) });
                return { panel, loadedRecipe };
            };

            const textOf = (panel: any, rootElement: any, className: string) => panel.findAll(rootElement, className).map((element: any) => element.textContent);
            const treeCardFolded = (panel: any, folderName: string) => panel.findAll(panel.cockpitBodyElement, 'treeCard')
                .find((treeCard: any) => panel.findAll(treeCard, 'treeFolder')[0]?.textContent === folderName);
            const clickNamed = (panel: any, rootElement: any, className: string, labelText: string) =>
                panel.findAll(rootElement, className).find((element: any) => element.textContent === labelText).dispatch('click');
            const openTab = (panel: any, folderName: string, tabLabel: string) => {
                const treeCard = treeCardFolded(panel, folderName);
                panel.chooseTreeCard(treeCard);
                clickNamed(panel, treeCard, 'treeTab', tabLabel);
                return treeCard;
            };
            const postedNamed = (panel: any, command: string) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === command);
            // ▶ RUN FAKER AND RESET SELECTION SIT AT THE TOP OF THE TREECIPE TAB (#255), BUILT ON THE CARD'S FIRST EXPAND
            const expandCard = (panel: any, folderName: string) => {
                const treeCard = treeCardFolded(panel, folderName);
                panel.chooseTreeCard(treeCard);
                return treeCard;
            };

            it('draws no Previous Versions tab, version row or summary, and asks the host for none (#265)', () => {

                const { panel } = renderHistoryRecipe();
                const leadCard = expandCard(panel, 'Lead-ONLY');
                panel.findAll(leadCard, 'treeTab').forEach((tabElement: any) => tabElement.dispatch('click'));

                expect(textOf(panel, leadCard, 'treeTab')).toEqual(['Treecipe', 'Previously Used Data Sets', 'Troubleshooting', 'Query', 'Treecipe Adapter', 'Branches']);
                expect(panel.findAll(leadCard, 'treeVersions')).toEqual([]);
                expect(panel.findAll(leadCard, 'treeVersion')).toEqual([]);
                expect(panel.findAll(leadCard, 'treeVersionToggle')).toEqual([]);
                expect(postedNamed(panel, 'loadVersionSummaries')).toEqual([]);
                expect(postedNamed(panel, 'diffTreeVersion')).toEqual([]);

                // A versionSummaries MESSAGE FROM AN OLDER HOST DRAWS NOTHING AND THROWS NOTHING
                panel.postToPanel({ command: 'versionSummaries', treeKey: LEAD_TREE_KEY, summaries: [{ runFolderName: HISTORY_CURRENT_RUN, isSummaryAvailable: true, fieldCount: 2, changeText: '' }], renderSequence: 1 });
                expect(postedNamed(panel, 'renderFailed')).toEqual([]);

            });

            it('lists every data set of the tree newest first on Previously Used Data Sets, tagged with its version or "version unknown"', () => {

                const { panel } = renderHistoryRecipe();
                const leadCard = openTab(panel, 'Lead-ONLY', 'Previously Used Data Sets');

                expect(textOf(panel, leadCard, 'treeDatasetDate')).toEqual(['2026-09-21 00:00:00 UTC', '2026-09-15 00:00:00 UTC', '2026-09-02 00:00:00 UTC']);
                expect(textOf(panel, leadCard, 'treeDatasetVersion')).toEqual(['current version', 'version unknown', 'version of 2026-09-01 00:00:00 UTC']);
                expect(textOf(panel, leadCard, 'treeDatasetCounts')).toEqual(['Lead: 5 records', 'Lead: 7 records', '']);

            });

            it('reads a legacy data set\'s counts on the Fake Sets tab only when the reader asks for them', () => {

                const { panel } = renderHistoryRecipe(3);
                const leadCard = openTab(panel, 'Lead-ONLY', 'Previously Used Data Sets');

                expect(postedNamed(panel, 'loadDatasetRecordCounts')).toEqual([]);
                expect(textOf(panel, leadCard, 'treeDatasetCountsLoad')).toEqual(['Show record counts']);

                panel.findAll(leadCard, 'treeDatasetCountsLoad')[0].dispatch('click');

                expect(postedNamed(panel, 'loadDatasetRecordCounts')).toEqual([{ command: 'loadDatasetRecordCounts', datasetFolderName: 'dataset-2026-09-02T00-00-00' }]);
                expect(textOf(panel, leadCard, 'treeDatasetCounts')[2]).toBe('Loading record counts…');

                panel.postToPanel({
                    command: 'datasetRecordCounts', datasetFolderName: 'dataset-2026-09-02T00-00-00',
                    recordCounts: [{ objectApiName: 'Lead', recordCount: 3 }], failureMessage: 'Could not count the records in collectionsApi-Broken.json.', renderSequence: 3
                });

                expect(textOf(panel, leadCard, 'treeDatasetCounts')[2]).toBe('Lead: 3 records · Could not count the records in collectionsApi-Broken.json.');

            });

            it('posts Open and Insert by data set name, with the card and tab they came from', () => {

                const { panel } = renderHistoryRecipe();
                const accountCard = openTab(panel, ACCOUNT_TREE_KEY, 'Previously Used Data Sets');
                // Insert… WAITS FOR THE ORG CHECK THE TREECIPE TAB STARTED (#541), ANSWERED HERE WITH NO ORG SELECTED
                panel.postToPanel({ command: 'dataOrgList', orgLabels: ['qa'], selectedOrgIndex: null, noOrgsMessage: '', renderSequence: 1 });

                panel.findAll(accountCard, 'treeDatasetOpen')[0].dispatch('click');
                panel.findAll(accountCard, 'treeDatasetInsert')[0].dispatch('click');

                expect(textOf(panel, accountCard, 'treeDatasetCounts')).toEqual(['Account: 2 records · Contact: 4 records · OtherChildObject__c: 0 records']);
                expect(postedNamed(panel, 'openDataset')).toEqual([{ command: 'openDataset', datasetFolderName: 'dataset-2026-09-21T00-00-00-2', treeKey: ACCOUNT_TREE_KEY, tab: 'datasets' }]);
                expect(postedNamed(panel, 'insertDataset')).toEqual([{ command: 'insertDataset', datasetFolderName: 'dataset-2026-09-21T00-00-00-2', treeKey: ACCOUNT_TREE_KEY, tab: 'datasets' }]);

            });

            it('lists a tree\'s data sets from every run, whichever run is on screen, and draws no history tabs on a card with no history', () => {

                const panel = runPanelScript();
                const loadedRecipe = loadHistoryRecipe('recipe-2026-09-01T00-00-00');
                panel.postToPanel({ command: 'recipeData', recipe: loadedRecipe.recipeViewModel, renderSequence: 1 });

                const leadCard = openTab(panel, 'Lead-ONLY', 'Previously Used Data Sets');
                expect(textOf(panel, leadCard, 'treeDatasetVersion')).toEqual(['version of 2026-09-20 10:00:00 UTC', 'version unknown', 'current version']);

                const withoutHistory = JSON.parse(JSON.stringify(loadedRecipe.recipeViewModel));
                withoutHistory.trees.forEach((tree: any) => { delete tree.history; });
                panel.postToPanel({ command: 'recipeData', recipe: withoutHistory, renderSequence: 2 });

                const bareCard = treeCardFolded(panel, 'Lead-ONLY');
                panel.chooseTreeCard(bareCard);
                expect(textOf(panel, bareCard, 'treeTab')).toEqual(['Treecipe', 'Troubleshooting', 'Query', 'Treecipe Adapter', 'Branches']);

            });

            it('says when a tree has no data sets at all', () => {

                const panel = runPanelScript();
                const loadedRecipe = loadHistoryRecipe();
                loadedRecipe.recipeViewModel.trees.forEach(tree => { tree.history.datasets = []; });
                panel.postToPanel({ command: 'recipeData', recipe: loadedRecipe.recipeViewModel, renderSequence: 1 });

                const leadCard = openTab(panel, 'Lead-ONLY', 'Previously Used Data Sets');
                expect(textOf(panel, leadCard, 'treeEmpty')).toEqual(['No data sets were made from this tree.']);

            });

            it('re-opens the card and tab a refresh names, after acknowledging the draw', () => {

                const { panel } = renderHistoryRecipe(9, { treeKey: LEAD_TREE_KEY, tab: 'datasets' });
                const leadCard = treeCardFolded(panel, 'Lead-ONLY');

                expect(panel.isHidden(panel.findAll(leadCard, 'treeDatasets')[0])).toBe(false);
                expect(postedNamed(panel, 'rendered')).toHaveLength(1);

            });

            it('searches Previously Used Data Sets by data set folder, and leaves the card\'s other tabs as they were', () => {

                const { panel } = renderHistoryRecipe();
                const leadCard = openTab(panel, 'Lead-ONLY', 'Previously Used Data Sets');
                const datasetsElement = panel.tabPanelOf(leadCard, 'treeDatasets');
                const visibleDatasetFolders = () => panel.findAll(datasetsElement, 'treeDataset')
                    .filter((datasetElement: any) => !panel.isHidden(datasetElement))
                    .map((datasetElement: any) => panel.findAll(datasetElement, 'treeDatasetFolder')[0].textContent);

                panel.typeIntoTabSearch(leadCard, 'treeDatasets', '09-21');

                expect(visibleDatasetFolders()).toEqual(['dataset-2026-09-21T00-00-00']);
                expect(textOf(panel, datasetsElement, 'tabMatchCount')).toEqual(['1 of 3 data sets']);

                // A DATE THE ROW DRAWS ONLY AS A LABEL IS NOT IN ITS FOLDER NAME, AND THE SEARCH SAYS WHAT IT MATCHES
                panel.typeIntoTabSearch(leadCard, 'treeDatasets', 'utc');
                expect(visibleDatasetFolders()).toEqual([]);

                clickNamed(panel, leadCard, 'treeTab', 'Treecipe');
                expect(textOf(panel, panel.tabPanelOf(leadCard, 'treeStructure'), 'tabMatchCount')).toEqual(['2 fields']);
                clickNamed(panel, leadCard, 'treeTab', 'Previously Used Data Sets');
                expect(panel.findAll(datasetsElement, 'tabSearchInput')[0].value).toBe('utc');

            });

            // #375: THE ONE BUTTON ALWAYS READS "Generate fake data and insert", AND IS DISABLED, WITH THE REASON, UNTIL THE TREE CAN BE INSERTED
            it('draws one insert button on each card that has a recipe, naming the file in its tooltip, no ▶ Run Faker, and none on a card without one', () => {

                const panel = runPanelScript();
                const loadedRecipe = loadHistoryRecipe();
                delete loadedRecipe.recipeViewModel.trees.find(tree => tree.treeKey === ACCOUNT_TREE_KEY).runFakerRecipeFileName;
                panel.postToPanel({ command: 'recipeData', recipe: loadedRecipe.recipeViewModel, renderSequence: 1 });

                // A FOLDED CARD HAS NO TREECIPE TAB YET, SO NO BUTTON
                expect(panel.findAll(treeCardFolded(panel, 'Lead-ONLY'), 'treeInsert')).toEqual([]);

                const leadCard = expandCard(panel, 'Lead-ONLY');
                const leadButtons = panel.findAll(leadCard, 'treeInsert');

                expect(leadButtons.map((button: any) => [button.textContent, button.disabled])).toEqual([[RECIPE_COCKPIT_INSERT_ACTION_LABEL, true]]);
                expect(leadButtons[0].attributes.title).toContain('recipe--Lead-ONLY-2026-09-20T10-00-00.yml');
                // OPENING THE TREECIPE TAB STARTS THE ORG CHECK, AND EVERY INSERT WAITS ON IT (#305)
                expect(textOf(panel, leadCard, 'treeInsertReason')).toEqual([`${RECIPE_COCKPIT_CANNOT_INSERT_PREFIX}${RECIPE_COCKPIT_ORG_CONNECTION_CHECK_INSERT_REASON}`]);
                expect(panel.findAll(panel.cockpitBodyElement, 'treeRunFaker')).toEqual([]);
                expect(panel.findAll(expandCard(panel, ACCOUNT_TREE_KEY), 'treeInsert')).toEqual([]);

            });

            it('with no org chosen, keeps the button enabled, posts insertTree on a click so the host asks for the org, and holds every card until the host says it ended', () => {

                const { panel } = renderHistoryRecipe(3);
                const leadButton = panel.findAll(expandCard(panel, 'Lead-ONLY'), 'treeInsert')[0];
                const accountButton = panel.findAll(expandCard(panel, ACCOUNT_TREE_KEY), 'treeInsert')[0];
                panel.postToPanel({ command: 'dataOrgList', orgLabels: ['qa'], selectedOrgIndex: null, noOrgsMessage: '', renderSequence: 3 });

                expect([leadButton, accountButton].map((button: any) => [button.textContent, button.disabled])).toEqual([[RECIPE_COCKPIT_INSERT_ACTION_LABEL, false], [RECIPE_COCKPIT_INSERT_ACTION_LABEL, false]]);
                expect(textOf(panel, panel.cockpitBodyElement, 'treeInsertReason')).toEqual([RECIPE_COCKPIT_CHOOSE_INSERT_ORG_NOTE, RECIPE_COCKPIT_CHOOSE_INSERT_ORG_NOTE]);

                leadButton.dispatch('click');
                leadButton.dispatch('click');

                expect(postedNamed(panel, 'insertTree')).toEqual([{ command: 'insertTree', treeKey: LEAD_TREE_KEY }]);
                expect(postedNamed(panel, 'generateTree')).toEqual([]);
                expect([leadButton.textContent, leadButton.disabled]).toEqual([RECIPE_COCKPIT_INSERT_RUNNING_LABEL, true]);
                expect([accountButton.disabled, textOf(panel, panel.cockpitBodyElement, 'treeInsertReason')[0]]).toEqual([true, `${RECIPE_COCKPIT_CANNOT_INSERT_PREFIX}Another tree is being inserted.`]);

                accountButton.dispatch('click');
                expect(postedNamed(panel, 'insertTree')).toHaveLength(1);

                panel.postToPanel({ command: 'insertState', isRunning: false, treeKey: LEAD_TREE_KEY });

                expect([leadButton, accountButton].map((button: any) => [button.textContent, button.disabled])).toEqual([[RECIPE_COCKPIT_INSERT_ACTION_LABEL, false], [RECIPE_COCKPIT_INSERT_ACTION_LABEL, false]]);

            });

            it('draws nothing for a posted generateState, which no host sends any more', () => {

                const { panel } = renderHistoryRecipe();
                const leadCard = expandCard(panel, 'Lead-ONLY');
                const before = panel.findAll(leadCard, 'treeInsert').map((button: any) => [button.textContent, button.disabled]);

                panel.postToPanel({ command: 'generateState', isRunning: true, treeKey: LEAD_TREE_KEY });

                expect(panel.findAll(leadCard, 'treeInsert').map((button: any) => [button.textContent, button.disabled])).toEqual(before);

            });

            describe('the header row tile', () => {

                const headerOf = (treeCard: any) => treeCard.children[0];
                const isOpen = (panel: any, treeCard: any) => !panel.isHidden(treeCard.children[1]);

                // #374: THE DROPDOWN CHOOSES THE CARD, SO THE HEADER NEITHER FOLDS IT NOR DRAWS A ▸
                it('neither opens nor closes the card from a click on the row, and draws no ▸', () => {

                    const { panel } = renderHistoryRecipe();
                    const leadCard = treeCardFolded(panel, 'Lead-ONLY');
                    panel.chooseTreeCard(leadCard);

                    expect(panel.findAll(leadCard, 'treeToggle')).toEqual([]);
                    expect(isOpen(panel, leadCard)).toBe(true);

                    headerOf(leadCard).dispatch('click');
                    panel.findAll(leadCard, 'treeTitle')[0].dispatch('click');
                    panel.findAll(leadCard, 'treeFolder')[0].dispatch('click');

                    expect(isOpen(panel, leadCard)).toBe(true);
                    expect(panel.isHidden(leadCard)).toBe(false);

                });

                // #217 TOOK 🔍 OUT: EACH TAB HAS ITS OWN SEARCH, SO THERE IS NO PANEL-WIDE ONE TO SCOPE
                // #255 MOVED RESET SELECTION INTO THE TREECIPE TAB; #263 TOOK REGENERATE OUT OF IT; #293 TOOK ▶ RUN FAKER OUT
                // #539 MOVED RESET SELECTIONS RIGHT OF THE GENERATE BUTTON
                it('keeps only ☆ and ✎ in the row\'s action group, and puts the generate button with Reset Selections to its right at the top of the Treecipe tab', () => {

                    const { panel } = renderHistoryRecipe();
                    const leadCard = treeCardFolded(panel, 'Lead-ONLY');
                    const actionGroup = headerOf(leadCard).children[0];

                    expect(actionGroup.classList.contains('treeHeaderActions')).toBe(true);
                    expect(actionGroup.children.map((actionElement: any) => actionElement.className)).toEqual(['sdtButton sdtButton-secondary sdtButton-compact treeFavorite', 'sdtButton sdtButton-secondary sdtButton-compact cockpitPencilButton treeRename']);
                    expect(panel.findAll(panel.cockpitBodyElement, 'treeScope')).toEqual([]);

                    expandCard(panel, 'Lead-ONLY');

                    expect(panel.findAll(actionGroup, 'treeInsert')).toEqual([]);
                    expect(panel.findAll(actionGroup, 'treeResetSelection')).toEqual([]);
                    const treecipeHeader = panel.findAll(panel.tabPanelOf(leadCard, 'treeStructure'), 'treecipeHeader')[0];
                    const treecipeActions = panel.findAll(treecipeHeader, 'treecipeActions')[0];
                    expect(panel.findAll(treecipeActions, 'treeResetSelection')).toEqual([]);
                    expect(panel.findAll(treecipeHeader, 'treeInsert')).toHaveLength(1);
                    const insertControls = panel.findAll(treecipeHeader, 'treeInsertControls')[0];
                    expect(insertControls.children.map((controlElement: any) => controlElement.className).slice(0, 2))
                        .toEqual(['sdtButton sdtButton-primary treeInsert', 'sdtButton sdtButton-secondary treeResetSelection hidden']);
                    expect(panel.findAll(insertControls, 'treeResetSelection')[0].textContent).toBe('Reset Selections');

                });

                it('draws no Regenerate recipe button or note in any card', () => {

                    const { panel } = renderHistoryRecipe();
                    const accountCard = expandCard(panel, ACCOUNT_TREE_KEY);
                    const leadCard = expandCard(panel, 'Lead-ONLY');

                    [accountCard, leadCard].forEach((treeCard: any) => {
                        expect(panel.findAll(treeCard, 'regenerateRecipe')).toEqual([]);
                        expect(panel.findAll(treeCard, 'regenerateNote')).toEqual([]);
                    });

                });

                it('inserts from the Treecipe tab without closing the card, and a DISABLED button neither toggles nor posts', () => {

                    const { panel } = renderHistoryRecipe();
                    const leadCard = expandCard(panel, 'Lead-ONLY');
                    const leadButton = panel.findAll(leadCard, 'treeInsert')[0];
                    panel.postToPanel({ command: 'dataOrgList', orgLabels: ['qa'], selectedOrgIndex: null, noOrgsMessage: '', renderSequence: 1 });

                    leadButton.dispatch('click');

                    expect(postedNamed(panel, 'insertTree')).toEqual([{ command: 'insertTree', treeKey: LEAD_TREE_KEY }]);
                    expect(isOpen(panel, leadCard)).toBe(true);

                    expect(leadButton.disabled).toBe(true);
                    leadButton.dispatch('click');

                    expect(postedNamed(panel, 'insertTree')).toHaveLength(1);
                    expect(isOpen(panel, leadCard)).toBe(true);

                });

            });

            it('writes every name from disk as text, so a data set folder named like markup stays text', () => {

                const panel = runPanelScript();
                const loadedRecipe = loadHistoryRecipe();
                const leadTree = loadedRecipe.recipeViewModel.trees.find(tree => tree.treeKey === LEAD_TREE_KEY);
                leadTree.history.datasets[0].datasetFolderName = '<img src=x onerror=alert(1)>';
                panel.postToPanel({ command: 'recipeData', recipe: loadedRecipe.recipeViewModel, renderSequence: 1 });

                const leadCard = openTab(panel, 'Lead-ONLY', 'Previously Used Data Sets');

                expect(textOf(panel, leadCard, 'treeDatasetFolder')[0]).toBe('<img src=x onerror=alert(1)>');
                expect(panel.findAll(leadCard, 'img')).toEqual([]);

            });

        });

    });

    describe('openRecipeCockpitPanel', () => {

        let createdWebviewPanel: any;
        let registeredDisposeHandler: () => void;
        let receivedMessageHandler: (panelMessage: any) => Promise<void>;
        let registeredMessageSubscriptions: { dispose: jest.Mock }[];
        let postedPanelMessages: any[];
        let createdStatusBarItems: { text: string; dispose: jest.Mock }[];

        // WHAT THE REAL PANEL ECHOES: THE SEQUENCE OF THE LAST MODEL IT WAS POSTED
        const lastRenderSequence = () => [...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === 'recipeData')?.renderSequence;

        function buildFakeWebviewPanel() {

            return {
                reveal: jest.fn(),
                dispose: jest.fn(),
                onDidDispose: jest.fn().mockImplementation((disposeHandler: () => void) => {
                    registeredDisposeHandler = disposeHandler;
                    return { dispose: jest.fn() };
                }),
                webview: {
                    html: '',
                    postMessage: jest.fn().mockImplementation((hostMessage: any) => {
                        postedPanelMessages.push(hostMessage);
                        return Promise.resolve(true);
                    }),
                    onDidReceiveMessage: jest.fn().mockImplementation((messageHandler: (panelMessage: any) => Promise<void>) => {
                        receivedMessageHandler = messageHandler;
                        const messageSubscription = { dispose: jest.fn() };
                        registeredMessageSubscriptions.push(messageSubscription);
                        return messageSubscription;
                    })
                }
            };

        }

        beforeEach(() => {

            postedPanelMessages = [];
            registeredMessageSubscriptions = [];
            createdStatusBarItems = [];

            createdWebviewPanel = buildFakeWebviewPanel();

            // THESE LIVE ON THE MODULE FACTORY RATHER THAN ON A SPY, SO restoreMocks DOES NOT REACH THEM
            (vscode.window.createWebviewPanel as jest.Mock).mockClear();
            (vscode.window.createWebviewPanel as jest.Mock).mockImplementation(() => createdWebviewPanel);

            jest.spyOn(VSCodeWorkspaceService, 'createStatusBarPhaseItem').mockImplementation((initialMessage: string) => {
                const statusBarItem = { text: initialMessage, dispose: jest.fn() };
                createdStatusBarItems.push(statusBarItem);
                return statusBarItem as any;
            });

            // THE PANEL IS HELD ON THE CLASS SO IT CAN BE REUSED ACROSS INVOCATIONS, SO IT SURVIVES BETWEEN TESTS UNLESS CLEARED
            (RecipeCockpitService as any).recipeCockpitPanel = undefined;
            (RecipeCockpitService as any).recipeCockpitMessageSubscription = undefined;

        });

        it('opens a scripted panel that is granted no local resource root at all', async () => {

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);

            expect(vscode.window.createWebviewPanel).toHaveBeenCalledTimes(1);

            const [actualViewType, actualPanelTitle, actualViewColumn, actualPanelOptions] =
                (vscode.window.createWebviewPanel as jest.Mock).mock.calls[0];

            expect(actualViewType).toBe(RECIPE_COCKPIT_VIEW_TYPE);
            expect(actualPanelTitle).toBe(RECIPE_COCKPIT_PANEL_TITLE);
            expect(actualViewColumn).toBe(vscode.ViewColumn.One);
            expect(actualPanelOptions).toEqual({ enableScripts: true, localResourceRoots: [] });
            expect(createdWebviewPanel.reveal).toHaveBeenCalled();

        });

        it('reports each phase in the status bar and clears it when the load ends', async () => {

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);

            expect(createdStatusBarItems).toHaveLength(1);
            expect(createdStatusBarItems[0].text).toContain(RECIPE_COCKPIT_LOAD_STEPS.drawing);
            expect(createdStatusBarItems[0].dispose).toHaveBeenCalled();

        });

        // A WEBVIEW THAT HAS NOT FINISHED LOADING DROPS WHAT IS POSTED TO IT, AND POSTING TWICE WOULD RENDER TWICE
        it('posts nothing before the panel is ready, then replays the loaded recipe once it is', async () => {

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);

            expect(postedPanelMessages).toEqual([]);

            await receivedMessageHandler({ command: 'ready' });

            const expectedRecipe = RecipeCockpitModelBuild.buildRecipeViewModel(MOCK_WORKSPACE_ROOT);
            RecipeCockpitTreeSelectionStore.applyObjectSelections(expectedRecipe, new Map());
            // A CARD THAT CAN GENERATE NAMES ITS RECIPE'S BACKEND (#734); THE MOCK RUN IS A SNOWFAKERY ONE
            expectedRecipe.trees.filter(tree => tree.runFakerRecipeFileName).forEach(tree => { tree.fakerService = 'snowfakery'; });
            expect(postedPanelMessages).toEqual([{
                command: 'recipeData',
                recipe: expectedRecipe,
                renderSequence: expect.any(Number)
            }, { command: 'featureFlags', enabledByIndex: [false] }]);

        });

        it('given a ready panel, posts each phase of a later load as it happens', async () => {

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            await receivedMessageHandler({ command: 'ready' });
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            postedPanelMessages.length = 0;

            await receivedMessageHandler({ command: 'selectRun', runFolderName: FAKER_JS_RUN_FOLDER_NAME });

            expect(postedPanelMessages.map(hostMessage => hostMessage.command)).toEqual([...Array(5).fill('loadPhase'), 'recipeData']);
            expect(postedPanelMessages[5].recipe.selectedRunFolderName).toBe(FAKER_JS_RUN_FOLDER_NAME);

        });

        /*
            The allow-lists are built when the model is posted but honoured only once the panel says
            it drew it -- a post succeeding says the message left the host, not that a row is on
            screen for the click to have come from.
        */
        it('opens a recipe line only after the panel has confirmed drawing the row it came from', async () => {

            const openFileInEditorSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            await receivedMessageHandler({ command: 'ready' });

            await receivedMessageHandler({ command: 'openSource', filePath: LATEST_RECIPE_FILE_PATH, lineNumber: 12 });
            expect(openFileInEditorSpy).not.toHaveBeenCalled();

            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            await receivedMessageHandler({ command: 'openSource', filePath: LATEST_RECIPE_FILE_PATH, lineNumber: 12 });

            expect(openFileInEditorSpy).toHaveBeenCalledWith(LATEST_RECIPE_FILE_PATH, 12);

        });

        it('posts a picklist row\'s values only once the panel has confirmed drawing it, and stops on a reload', async () => {

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            await receivedMessageHandler({ command: 'ready' });

            const postedPicklistValues = () => postedPanelMessages.filter(hostMessage => hostMessage.command === 'picklistValues');
            const loadIndustryValues = () => receivedMessageHandler({ command: 'loadPicklistValues', objectApiName: 'Account', fieldApiName: 'Industry' });

            await loadIndustryValues();
            expect(postedPicklistValues()).toEqual([]);

            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            await loadIndustryValues();

            expect(postedPicklistValues()).toEqual([{
                command: 'picklistValues',
                objectApiName: 'Account',
                fieldApiName: 'Industry',
                picklistValues: [],
                recordTypePicklistValues: [],
                renderSequence: lastRenderSequence()
            }]);

            await receivedMessageHandler({ command: 'ready' });
            await loadIndustryValues();

            expect(postedPicklistValues()).toHaveLength(1);

        });

        // EVERY RELOAD OF THE DOCUMENT PUTS THE PANEL BACK TO "NOTHING DRAWN" UNTIL THE REPLAY IS
        it('given the panel reloads, refuses actions until the replayed recipe is drawn again', async () => {

            const openFileInEditorSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            await receivedMessageHandler({ command: 'ready' });
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            await receivedMessageHandler({ command: 'ready' });

            await receivedMessageHandler({ command: 'openSource', filePath: LATEST_RECIPE_FILE_PATH, lineNumber: 12 });

            expect(openFileInEditorSpy).not.toHaveBeenCalled();

        });

        it('given a failure to draw, empties the allow-lists and reports it once', async () => {

            const openFileInEditorSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);
            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            await receivedMessageHandler({ command: 'ready' });
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            await receivedMessageHandler({ command: 'renderFailed', phase: 'render', message: 'boom' });
            await receivedMessageHandler({ command: 'renderFailed', phase: 'render', message: 'boom' });
            await receivedMessageHandler({ command: 'openSource', filePath: LATEST_RECIPE_FILE_PATH, lineNumber: 12 });

            expect(handleCapturedErrorSpy).toHaveBeenCalledTimes(1);
            expect(handleCapturedErrorSpy.mock.calls[0][0].message).toContain('boom');
            expect(handleCapturedErrorSpy.mock.calls[0][1]).toBe('openRecipeCockpit');
            expect(openFileInEditorSpy).not.toHaveBeenCalled();

        });

        it('given the recipe file now resolves outside the workspace, warns instead of opening it', async () => {

            const openFileInEditorSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);
            const showWarningMessageSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            await receivedMessageHandler({ command: 'ready' });
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });

            // A SYMLINK SWAPPED IN AFTER THE MODEL WAS BUILT
            jest.spyOn(SfdxProjectService, 'isPathContainedInWorkspace').mockReturnValue(false);
            await receivedMessageHandler({ command: 'openSource', filePath: LATEST_RECIPE_FILE_PATH, lineNumber: 12 });

            expect(openFileInEditorSpy).not.toHaveBeenCalled();
            expect(String(showWarningMessageSpy.mock.calls[0][0])).toContain('outside this workspace');

        });

        it('given the recipe file was deleted since the render, warns instead of opening it', async () => {

            const openFileInEditorSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);
            const showWarningMessageSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
            jest.spyOn(fs, 'existsSync').mockReturnValue(false);

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            await receivedMessageHandler({ command: 'ready' });
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            await receivedMessageHandler({ command: 'openSource', filePath: LATEST_RECIPE_FILE_PATH, lineNumber: 12 });

            expect(openFileInEditorSpy).not.toHaveBeenCalled();
            expect(showWarningMessageSpy).toHaveBeenCalledTimes(1);

        });

        /*
            A load that throws puts the failure in the panel and still reaches the command's error
            handler, which is the one that reports it.
        */
        it('given the load throws, shows the failure in the panel and rethrows it to the command', async () => {

            jest.spyOn(RecipeCockpitModelBuild, 'findGeneratedRecipeRuns').mockImplementation(() => {
                throw new Error('EACCES');
            });

            await expect(RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT)).rejects.toThrow('EACCES');

            await receivedMessageHandler({ command: 'ready' });

            expect(postedPanelMessages).toEqual([{ command: 'loadFailed', message: `The Recipe Cockpit could not finish loading: EACCES. ${RECIPE_COCKPIT_LOAD_FAILED_ADVICE.open}` }, { command: 'featureFlags', enabledByIndex: [false] }]);
            expect(createdStatusBarItems[0].dispose).toHaveBeenCalled();

        });

        it('given a run chosen from the panel fails to load, routes the error through ErrorHandlingService', async () => {

            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            await receivedMessageHandler({ command: 'ready' });
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });

            jest.spyOn(RecipeCockpitModelBuild, 'loadRecipeRunInSteps').mockImplementation(() => {
                throw new Error('EIO');
            });
            await receivedMessageHandler({ command: 'selectRun', runFolderName: FAKER_JS_RUN_FOLDER_NAME });

            expect(handleCapturedErrorSpy).toHaveBeenCalledTimes(1);
            expect(handleCapturedErrorSpy.mock.calls[0][1]).toBe('openRecipeCockpit');
            expect(postedPanelMessages).toContainEqual({ command: 'loadFailed', message: `The Recipe Cockpit could not finish loading: EIO. ${RECIPE_COCKPIT_LOAD_FAILED_ADVICE.switch}` });

        });

        /*
            A run chosen while another is still loading supersedes it. The superseded load must not
            render over the one the reader asked for last, whichever finishes first.
        */
        it('given a second run is chosen before the first finishes loading, renders only the second', async () => {

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            await receivedMessageHandler({ command: 'ready' });
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            postedPanelMessages.length = 0;

            const firstSelection = receivedMessageHandler({ command: 'selectRun', runFolderName: FAKER_JS_RUN_FOLDER_NAME });
            const secondSelection = receivedMessageHandler({ command: 'selectRun', runFolderName: LATEST_RUN_FOLDER_NAME });
            await Promise.all([firstSelection, secondSelection]);

            const renderedRunFolderNames = postedPanelMessages
                .filter(hostMessage => hostMessage.command === 'recipeData')
                .map(hostMessage => hostMessage.recipe.selectedRunFolderName);

            expect(renderedRunFolderNames).toEqual([LATEST_RUN_FOLDER_NAME]);

        });

        it('given a superseded load throws, neither shows nor reports its failure', async () => {

            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            await receivedMessageHandler({ command: 'ready' });
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            postedPanelMessages.length = 0;

            const loadRecipeRunInSteps = RecipeCockpitModelBuild.loadRecipeRunInSteps.bind(RecipeCockpitModelBuild);
            let isFailingReadReached = false;
            jest.spyOn(RecipeCockpitModelBuild, 'loadRecipeRunInSteps').mockImplementation(function* (...loadArguments) {
                if ( loadArguments[2] === FAKER_JS_RUN_FOLDER_NAME ) {
                    yield { stepName: 'readingObjectsWrapper' };
                    isFailingReadReached = true;
                    throw new Error('EIO');
                }
                return yield* loadRecipeRunInSteps(...loadArguments);
            });

            // THE FIRST LOAD IS INSIDE ITS READING STEP WHEN THE SECOND REPLACES IT, SO IT STOPS THERE (#836)
            const firstSelection = receivedMessageHandler({ command: 'selectRun', runFolderName: FAKER_JS_RUN_FOLDER_NAME });
            await new Promise(resolveTick => setImmediate(resolveTick));
            const secondSelection = receivedMessageHandler({ command: 'selectRun', runFolderName: LATEST_RUN_FOLDER_NAME });
            await Promise.all([firstSelection, secondSelection]);

            expect(isFailingReadReached).toBe(false);
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();
            expect(postedPanelMessages.map(hostMessage => hostMessage.command)).not.toContain('loadFailed');

        });

        it('given a load fails in the very step it was replaced in, neither shows nor reports its failure', async () => {

            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);
            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            await receivedMessageHandler({ command: 'ready' });
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            postedPanelMessages.length = 0;

            let secondSelection: Promise<void> | undefined;
            const loadRecipeRunInSteps = RecipeCockpitModelBuild.loadRecipeRunInSteps.bind(RecipeCockpitModelBuild);
            jest.spyOn(RecipeCockpitModelBuild, 'loadRecipeRunInSteps').mockImplementation((...loadArguments) => {
                if ( loadArguments[2] === FAKER_JS_RUN_FOLDER_NAME ) {
                    secondSelection = receivedMessageHandler({ command: 'selectRun', runFolderName: LATEST_RUN_FOLDER_NAME });
                    throw new Error('EIO');
                }
                return loadRecipeRunInSteps(...loadArguments);
            });

            await receivedMessageHandler({ command: 'selectRun', runFolderName: FAKER_JS_RUN_FOLDER_NAME });
            await secondSelection;

            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();
            expect(postedPanelMessages.map(hostMessage => hostMessage.command)).not.toContain('loadFailed');
            expect(postedPanelMessages[postedPanelMessages.length - 1].recipe.selectedRunFolderName).toBe(LATEST_RUN_FOLDER_NAME);

        });

        it('given the panel is closed while it loads, renders nothing into it', async () => {

            const openingLoad = RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            registeredDisposeHandler();
            await openingLoad;

            expect(postedPanelMessages).toBeEmpty();
            expect(createdStatusBarItems[0].dispose).toHaveBeenCalled();

        });

        it('given the load throws something that is not an Error, still says what it was', async () => {

            const nonErrorThrowable: unknown = 'EACCES';
            jest.spyOn(RecipeCockpitModelBuild, 'findGeneratedRecipeRuns').mockImplementation(() => {
                throw nonErrorThrowable;
            });

            await expect(RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT)).rejects.toBe('EACCES');
            await receivedMessageHandler({ command: 'ready' });

            expect(postedPanelMessages).toEqual([{ command: 'loadFailed', message: `The Recipe Cockpit could not finish loading: EACCES. ${RECIPE_COCKPIT_LOAD_FAILED_ADVICE.open}` }, { command: 'featureFlags', enabledByIndex: [false] }]);

        });

        it('given the command is run again, reveals the panel the window already has rather than opening a duplicate', async () => {

            const firstCockpitPanel = await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            const secondCockpitPanel = await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);

            expect(vscode.window.createWebviewPanel).toHaveBeenCalledTimes(1);
            expect(secondCockpitPanel).toBe(firstCockpitPanel);
            expect(createdWebviewPanel.reveal).toHaveBeenCalledTimes(2);

        });

        it('given the command is run again, builds the reused panel a document with a fresh nonce', async () => {

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            const firstShellHtml = createdWebviewPanel.webview.html;

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            const secondShellHtml = createdWebviewPanel.webview.html;

            const readNonce = (shellHtml: string) => shellHtml.match(/<script nonce="([A-Za-z0-9]{32})">/)?.[1];

            expect(readNonce(firstShellHtml)).toMatch(/^[A-Za-z0-9]{32}$/);
            expect(readNonce(secondShellHtml)).not.toBe(readNonce(firstShellHtml));

        });

        // TWO LISTENERS ANSWERING ONE "ready" WOULD REPLAY THE MODEL TWICE
        it('given the command is run again, disposes the subscription it is replacing', async () => {

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);

            expect(registeredMessageSubscriptions).toHaveLength(2);
            expect(registeredMessageSubscriptions[0].dispose).toHaveBeenCalled();
            expect(registeredMessageSubscriptions[1].dispose).not.toHaveBeenCalled();

        });

        it('given an unrecognized command, posts nothing back', async () => {

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);

            await receivedMessageHandler({ command: 'traverseRecipe' });

            expect(postedPanelMessages).toBeEmpty();

        });

        // POSTING TO A DISPOSED WEBVIEW THROWS, AND THAT WOULD REACH THE USER AS AN ERROR FOR CLOSING A TAB
        it('given the panel was closed before its message was handled, posts nothing back', async () => {

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);

            registeredDisposeHandler();
            await receivedMessageHandler({ command: 'ready' });

            expect(postedPanelMessages).toBeEmpty();

        });

        it('given the panel was closed, opens a new one the next time the command is run', async () => {

            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);
            registeredDisposeHandler();

            expect(registeredMessageSubscriptions[0].dispose).toHaveBeenCalled();

            createdWebviewPanel = buildFakeWebviewPanel();
            await RecipeCockpitService.openRecipeCockpitPanel(MOCK_WORKSPACE_ROOT);

            expect(vscode.window.createWebviewPanel).toHaveBeenCalledTimes(2);

        });

        describe('the history tabs', () => {

            const LEAD_TREE_KEY = 'Lead-ONLY';
            const FAKER_JS_LEAD_RUN = 'recipe-fakerjs-2026-09-10T00-00-00';
            const OLDEST_LEAD_RUN = 'recipe-2026-09-01T00-00-00';
            const LEGACY_DATASET = 'dataset-2026-09-02T00-00-00';
            const RECORDED_DATASET = 'dataset-2026-09-21T00-00-00';

            let showWarningMessageSpy: jest.SpyInstance;
            let temporaryWorkspaceRoots: string[];

            const executedCommandsNamed = (commandName: string) => (vscode.commands.executeCommand as jest.Mock).mock.calls
                .filter(commandCall => commandCall[0] === commandName);

            const openRenderedHistoryCockpit = async (workspaceRoot = HISTORY_WORKSPACE_ROOT) => {
                await RecipeCockpitService.openRecipeCockpitPanel(workspaceRoot);
                await receivedMessageHandler({ command: 'ready' });
                await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            };

            // A COPY, SO A TEST CAN DELETE WHAT THE MODEL NAMED AFTER IT WAS DRAWN
            const copyHistoryWorkspace = () => {
                const temporaryWorkspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-cockpit-history-'));
                fs.cpSync(HISTORY_WORKSPACE_ROOT, temporaryWorkspaceRoot, { recursive: true });
                temporaryWorkspaceRoots.push(temporaryWorkspaceRoot);
                return temporaryWorkspaceRoot;
            };

            beforeEach(() => {
                temporaryWorkspaceRoots = [];
                (vscode.commands.executeCommand as jest.Mock).mockReset();
                showWarningMessageSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
            });

            afterEach(() => {
                temporaryWorkspaceRoots.forEach(temporaryWorkspaceRoot => fs.rmSync(temporaryWorkspaceRoot, { recursive: true, force: true }));
            });

            it('opens no diff and reads no wrapper for the removed Previous Versions tab, even once the model is drawn (#265)', async () => {

                const readFileSpy = jest.spyOn(fs, 'readFileSync');
                await openRenderedHistoryCockpit();
                readFileSpy.mockClear();
                postedPanelMessages.length = 0;

                await receivedMessageHandler({ command: 'diffTreeVersion', treeKey: LEAD_TREE_KEY, runFolderName: OLDEST_LEAD_RUN });
                await receivedMessageHandler({ command: 'diffTreeVersion', treeKey: LEAD_TREE_KEY, runFolderName: FAKER_JS_LEAD_RUN });
                await receivedMessageHandler({ command: 'loadVersionSummaries', treeKey: LEAD_TREE_KEY });

                expect(executedCommandsNamed('vscode.diff')).toEqual([]);
                expect(postedPanelMessages).toEqual([]);
                expect(readFileSpy.mock.calls.filter(([filePath]) => String(filePath).includes('treecipeObjectsWrapper'))).toEqual([]);

            });

            it('counts a legacy data set\'s records from its Collections API files, and says which file it could not read', async () => {

                await openRenderedHistoryCockpit();
                await receivedMessageHandler({ command: 'loadDatasetRecordCounts', datasetFolderName: LEGACY_DATASET });
                await receivedMessageHandler({ command: 'loadDatasetRecordCounts', datasetFolderName: RECORDED_DATASET });

                expect(postedPanelMessages.filter(hostMessage => hostMessage.command === 'datasetRecordCounts')).toEqual([{
                    command: 'datasetRecordCounts',
                    datasetFolderName: LEGACY_DATASET,
                    recordCounts: [{ objectApiName: 'Lead', recordCount: 3 }],
                    failureMessage: 'Could not count the records in collectionsApi-Broken.json.',
                    renderSequence: lastRenderSequence()
                }]);

            });

            it('reveals a data set folder in the Explorer, and inserts one without Insert Data Set by Directory or its own picker (#541)', async () => {

                const promptSpy = jest.spyOn(VSCodeWorkspaceService, 'promptForAuthenticatedOrgDetailOnceListed').mockResolvedValue(undefined);
                jest.spyOn(SalesforceOrgService, 'listDataOrgDetails').mockResolvedValue({ orgDetails: [], hiddenOrgReasonCounts: { production: 0, expired: 0, deleted: 0, notConnected: 0 } } as any);

                await openRenderedHistoryCockpit();
                await receivedMessageHandler({ command: 'openDataset', datasetFolderName: RECORDED_DATASET });
                await receivedMessageHandler({ command: 'insertDataset', datasetFolderName: RECORDED_DATASET });

                const datasetFolderPath = path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'FakeDataSets', RECORDED_DATASET);

                expect(executedCommandsNamed('revealInExplorer')).toEqual([['revealInExplorer', vscode.Uri.file(datasetFolderPath)]]);
                expect(executedCommandsNamed(RECIPE_COCKPIT_INSERT_DATASET_COMMAND)).toEqual([]);
                // NO ORG IS SELECTED, SO THE TARGET ORG MANAGER'S OWN LISTING IS ASKED, ONCE
                expect(promptSpy).toHaveBeenCalledTimes(1);

            });

            it('stops honouring every history action when the document reloads, until the replayed model is drawn', async () => {

                await openRenderedHistoryCockpit();
                await receivedMessageHandler({ command: 'ready' });

                await receivedMessageHandler({ command: 'openDataset', datasetFolderName: RECORDED_DATASET });
                await receivedMessageHandler({ command: 'insertDataset', datasetFolderName: RECORDED_DATASET });
                await receivedMessageHandler({ command: 'loadDatasetRecordCounts', datasetFolderName: LEGACY_DATASET });

                expect((vscode.commands.executeCommand as jest.Mock).mock.calls).toEqual([]);
                expect(postedPanelMessages.filter(hostMessage => hostMessage.command === 'datasetRecordCounts')).toEqual([]);

            });

            it('given a data set deleted after the draw, says it no longer exists and reloads the run with the reader\'s card and tab open', async () => {

                const temporaryWorkspaceRoot = copyHistoryWorkspace();

                await openRenderedHistoryCockpit(temporaryWorkspaceRoot);
                fs.rmSync(path.join(temporaryWorkspaceRoot, 'treecipe', 'FakeDataSets', RECORDED_DATASET), { recursive: true });
                postedPanelMessages.length = 0;

                await receivedMessageHandler({ command: 'insertDataset', datasetFolderName: RECORDED_DATASET, treeKey: LEAD_TREE_KEY, tab: 'datasets' });

                expect(executedCommandsNamed(RECIPE_COCKPIT_INSERT_DATASET_COMMAND)).toEqual([]);
                expect(showWarningMessageSpy).toHaveBeenCalledWith(`The data set "${RECORDED_DATASET}" no longer exists in this workspace. The Recipe Cockpit has reloaded its data sets.`);

                const reloadedRecipeData = postedPanelMessages.find(hostMessage => hostMessage.command === 'recipeData');
                const reloadedLeadTree = reloadedRecipeData.recipe.trees.find((tree: any) => tree.treeKey === LEAD_TREE_KEY);

                expect(reloadedRecipeData.focusTree).toEqual({ treeKey: LEAD_TREE_KEY, tab: 'datasets' });
                // THE SAME RUN, SO THE PANEL MATCHES THE PLACE BY RUN NAME; ONLY Regenerate CARRIES IT ACROSS RUNS
                expect(reloadedRecipeData.carryPlaceAcrossRuns).toBeUndefined();
                expect(reloadedRecipeData.recipe.selectedRunFolderName).toBe(HISTORY_CURRENT_RUN);
                expect(reloadedLeadTree.history.datasets.map((dataset: any) => dataset.datasetFolderName)).not.toContain(RECORDED_DATASET);

                // A FOCUS IS FOR THE ONE DRAW AFTER THE RELOAD -- A REVEAL LATER MUST NOT RE-OPEN A CARD THE READER HAS CLOSED SINCE
                postedPanelMessages.length = 0;
                await receivedMessageHandler({ command: 'ready' });

                expect(postedPanelMessages.find(hostMessage => hostMessage.command === 'recipeData')).not.toHaveProperty('focusTree');

            });

            it('given a data set deleted after the draw, refuses to open it and drops a focus that names no history tab', async () => {

                const temporaryWorkspaceRoot = copyHistoryWorkspace();

                await openRenderedHistoryCockpit(temporaryWorkspaceRoot);
                fs.rmSync(path.join(temporaryWorkspaceRoot, 'treecipe', 'FakeDataSets', RECORDED_DATASET), { recursive: true });
                postedPanelMessages.length = 0;

                await receivedMessageHandler({ command: 'openDataset', datasetFolderName: RECORDED_DATASET, treeKey: LEAD_TREE_KEY, tab: 'treecipe' });

                expect(executedCommandsNamed('revealInExplorer')).toEqual([]);
                expect(showWarningMessageSpy).toHaveBeenCalledTimes(1);
                expect(postedPanelMessages.find(hostMessage => hostMessage.command === 'recipeData')).not.toHaveProperty('focusTree');

            });

            it('given a legacy data set deleted before its counts are read, says it is gone rather than counting nothing', async () => {

                const temporaryWorkspaceRoot = copyHistoryWorkspace();

                await openRenderedHistoryCockpit(temporaryWorkspaceRoot);
                fs.rmSync(path.join(temporaryWorkspaceRoot, 'treecipe', 'FakeDataSets', LEGACY_DATASET), { recursive: true });

                await receivedMessageHandler({ command: 'loadDatasetRecordCounts', datasetFolderName: LEGACY_DATASET });

                expect(postedPanelMessages.filter(hostMessage => hostMessage.command === 'datasetRecordCounts')).toEqual([
                    expect.objectContaining({ recordCounts: [], failureMessage: 'This data set is no longer in the workspace.' })
                ]);

            });

            it('given a legacy data set whose every Collections API file reads, reports no failure', async () => {

                const temporaryWorkspaceRoot = copyHistoryWorkspace();
                fs.rmSync(path.join(temporaryWorkspaceRoot, 'treecipe', 'FakeDataSets', LEGACY_DATASET, 'DatasetFilesForCollectionsApi', 'collectionsApi-Broken.json'));

                await openRenderedHistoryCockpit(temporaryWorkspaceRoot);
                await receivedMessageHandler({ command: 'loadDatasetRecordCounts', datasetFolderName: LEGACY_DATASET });

                expect(postedPanelMessages.filter(hostMessage => hostMessage.command === 'datasetRecordCounts')).toEqual([
                    expect.objectContaining({ recordCounts: [{ objectApiName: 'Lead', recordCount: 3 }], failureMessage: '' })
                ]);

            });

            it('given a legacy data set whose Collections API folder resolves outside the workspace, does not count it', async () => {

                const temporaryWorkspaceRoot = copyHistoryWorkspace();
                const outsideFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-cockpit-outside-'));
                temporaryWorkspaceRoots.push(outsideFolderPath);
                const collectionsApiFolderPath = path.join(temporaryWorkspaceRoot, 'treecipe', 'FakeDataSets', LEGACY_DATASET, 'DatasetFilesForCollectionsApi');
                fs.writeFileSync(path.join(outsideFolderPath, 'collectionsApi-Secret.json'), JSON.stringify({ records: [{}] }));
                fs.rmSync(collectionsApiFolderPath, { recursive: true });
                fs.symlinkSync(outsideFolderPath, collectionsApiFolderPath, 'dir');

                await openRenderedHistoryCockpit(temporaryWorkspaceRoot);
                await receivedMessageHandler({ command: 'loadDatasetRecordCounts', datasetFolderName: LEGACY_DATASET });

                expect(postedPanelMessages.filter(hostMessage => hostMessage.command === 'datasetRecordCounts')).toEqual([
                    expect.objectContaining({ recordCounts: [], failureMessage: expect.stringContaining('resolves outside the workspace') })
                ]);

            });

        });

        describe('Generate Treecipe from the no-run empty state (#214)', () => {

            const EMPTY_WORKSPACE_ROOT = path.join(MOCK_WORKSPACE_ROOT, 'doesNotExist');
            const lastRecipe = () => [...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === 'recipeData')?.recipe;

            const openRenderedEmptyCockpit = async () => {
                await RecipeCockpitService.openRecipeCockpitPanel(EMPTY_WORKSPACE_ROOT);
                await receivedMessageHandler({ command: 'ready' });
                await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            };

            beforeEach(() => {

                (vscode.commands.executeCommand as jest.Mock).mockReset();
                (vscode.commands.executeCommand as jest.Mock).mockResolvedValue(undefined);

            });

            it('runs Generate Treecipe without its toast, then loads the run it wrote', async () => {

                const findGeneratedRecipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns.bind(RecipeCockpitModelBuild);
                let hasGenerated = false;
                (vscode.commands.executeCommand as jest.Mock).mockImplementation(async () => { hasGenerated = true; });
                // THE RUN "WRITTEN" IS THE FIXTURE WORKSPACE'S, FOUND ONLY ONCE GENERATION HAS FINISHED
                jest.spyOn(RecipeCockpitModelBuild, 'findGeneratedRecipeRuns').mockImplementation(generatedRecipesFolderPath => (
                    hasGenerated
                        ? findGeneratedRecipeRuns(path.join(MOCK_WORKSPACE_ROOT, path.relative(EMPTY_WORKSPACE_ROOT, generatedRecipesFolderPath)))
                        : []
                ));

                await openRenderedEmptyCockpit();
                expect(lastRecipe().runs).toEqual([]);

                await receivedMessageHandler({ command: 'generateTreecipe' });

                expect(vscode.commands.executeCommand).toHaveBeenCalledTimes(1);
                expect(vscode.commands.executeCommand).toHaveBeenCalledWith(RECIPE_COCKPIT_GENERATE_TREECIPE_COMMAND, { isCompletionNotificationSuppressed: true });
                expect(lastRecipe().runs.length).toBeGreaterThan(0);
                expect(lastRecipe().trees.length).toBeGreaterThan(0);
                expect([...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === 'recipeData').focusTree).toBeUndefined();

                // A RUN IS ON SCREEN NOW, SO THE EMPTY STATE'S BUTTON IS NO LONGER HONOURED
                await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
                await receivedMessageHandler({ command: 'generateTreecipe' });
                expect(vscode.commands.executeCommand).toHaveBeenCalledTimes(1);

            });

            it('given the panel has not confirmed drawing the empty state, does not generate', async () => {

                await RecipeCockpitService.openRecipeCockpitPanel(EMPTY_WORKSPACE_ROOT);
                await receivedMessageHandler({ command: 'ready' });

                await receivedMessageHandler({ command: 'generateTreecipe' });

                expect(vscode.commands.executeCommand).not.toHaveBeenCalled();

            });

            it('given a second click while Generate Treecipe runs, generates once', async () => {

                let finishGeneration: () => void = () => undefined;
                (vscode.commands.executeCommand as jest.Mock).mockImplementation(() => new Promise<void>(resolvePromise => { finishGeneration = resolvePromise; }));
                await openRenderedEmptyCockpit();

                const firstClick = receivedMessageHandler({ command: 'generateTreecipe' });
                await receivedMessageHandler({ command: 'generateTreecipe' });
                finishGeneration();
                await firstClick;

                expect(vscode.commands.executeCommand).toHaveBeenCalledTimes(1);

            });

            it('given Generate Treecipe fails or writes nothing, reloads the empty state, which offers the button again, and reports the failure once', async () => {

                const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);
                (vscode.commands.executeCommand as jest.Mock).mockRejectedValueOnce(new Error('no config'));
                await openRenderedEmptyCockpit();
                const emptyRenderSequence = lastRenderSequence();

                await receivedMessageHandler({ command: 'generateTreecipe' });

                expect(lastRenderSequence()).toBeGreaterThan(emptyRenderSequence);
                expect(lastRecipe().emptyStateMessage).toBe(RECIPE_COCKPIT_NO_RUN_MESSAGE);
                expect(handleCapturedErrorSpy).toHaveBeenCalledTimes(1);
                expect(handleCapturedErrorSpy.mock.calls[0][0]).toEqual(new Error('no config'));

                // CANCELLED OR FAILED, THE RELOADED EMPTY STATE CAN START GENERATION AGAIN ONCE IT IS DRAWN
                await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
                await receivedMessageHandler({ command: 'generateTreecipe' });
                expect(vscode.commands.executeCommand).toHaveBeenCalledTimes(2);

            });

            it('given the empty state failed to draw, honours nothing', async () => {

                jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);
                await openRenderedEmptyCockpit();

                await receivedMessageHandler({ command: 'renderFailed', phase: 'render', message: 'boom', stack: '' });
                await receivedMessageHandler({ command: 'generateTreecipe' });

                expect(vscode.commands.executeCommand).not.toHaveBeenCalled();

            });

            // NOTHING IN FLIGHT MASKS THIS RESET: A MODEL WITH A RUN WAS POSTED, AND ITS "rendered" HAS NOT ARRIVED
            it('given a model with a run is posted over the drawn empty state, honours nothing before or after its ack', async () => {

                await openRenderedEmptyCockpit();

                (RecipeCockpitService as any).renderRecipeModel(createdWebviewPanel, RecipeCockpitModelBuild.loadRecipeRunByRuns(
                    RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(MOCK_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes')),
                    MOCK_WORKSPACE_ROOT
                ));
                expect(lastRecipe().runs.length).toBeGreaterThan(0);

                await receivedMessageHandler({ command: 'generateTreecipe' });
                await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
                await receivedMessageHandler({ command: 'generateTreecipe' });

                expect(vscode.commands.executeCommand).not.toHaveBeenCalled();

            });

            it('given the document reloads, honours nothing until the replayed empty state is drawn again', async () => {

                await openRenderedEmptyCockpit();

                await receivedMessageHandler({ command: 'ready' });
                await receivedMessageHandler({ command: 'generateTreecipe' });

                expect(vscode.commands.executeCommand).not.toHaveBeenCalled();

            });

        });

    });

    describe('the preview warning the feature flag is accepted through', () => {

        // A LABEL QUERY RATHER THAN ISSUE NUMBERS, WHICH GO STALE AS SLICES SPLIT
        it('points at every issue carrying the recipe-cockpit label in this repository', () => {

            expect(RECIPE_COCKPIT_ISSUES_URL).toStartWith('https://github.com/jdschleicher/Salesforce-Data-Treecipe/issues');
            expect(RECIPE_COCKPIT_ISSUES_URL).toContain('label%3Arecipe-cockpit');

        });

        // A MODAL RENDERS ITS DETAIL AS PLAIN TEXT, SO THE BUTTON IS THE LINK AND THIS LINE IS WHAT A READER CAN COPY
        it('names the url, the setting it writes, the scope it writes it at, and that it can write to a sandbox', () => {

            expect(RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL).toContain(RECIPE_COCKPIT_ISSUES_URL);
            expect(RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL).toContain('salesforce-data-treecipe.recipeCockpitEnabled');
            expect(RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL).toContain('THIS WORKSPACE');
            // A READER OPTING IN IS TOLD THE PANEL CAN INSERT RECORDS, AND ONLY INTO A SANDBOX
            expect(RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL).toContain('It CAN WRITE TO AN ORG');
            expect(RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL).toContain('only for an org that reports itself as a sandbox');
            // #266: THE COMPARE TAB IS GONE, SO THE OPT-IN NO LONGER PROMISES A COMPARISON WITH AN ORG
            expect(RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL).not.toMatch(/compar/i);

        });

        it('is not reachable from the panel document, which loads and links nothing', () => {

            const actualShellHtml = RecipeCockpitShell.buildWebviewShellHtml('testNonce');

            expect(actualShellHtml).not.toContain(RECIPE_COCKPIT_ISSUES_URL);
            expect(actualShellHtml).not.toContain('github.com');

        });

    });

});
