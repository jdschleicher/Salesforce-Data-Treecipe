import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import * as childProcess from 'child_process';

import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as vscode from 'vscode';

jest.mock('vscode', () => ({
    workspace: {
        workspaceFolders: undefined,
        getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn() }),
        fs: { readDirectory: jest.fn(), readFile: jest.fn() }
    },
    Uri: {
        file: (filePath: string) => ({ fsPath: filePath }),
        joinPath: jest.fn(),
        parse: (uriValue: string) => ({ toString: () => uriValue })
    },
    // THE COCKPIT PREVIEW WARNING'S "View Known Issues" IS THE ONLY CALLER -- IT OPENS A BROWSER
    env: { openExternal: jest.fn() },
    window: {
        showWarningMessage: jest.fn(),
        showInformationMessage: jest.fn(),
        showErrorMessage: jest.fn(),
        showQuickPick: jest.fn(),
        showTextDocument: jest.fn(),
        createOutputChannel: jest.fn(),
        /*
            Runs the task immediately with a never-cancelled token, so the tests exercise the real
            body of the progress callback rather than a stub standing in for it.
        */
        withProgress: jest.fn().mockImplementation((_progressOptions, task) => task(
            { report: jest.fn() },
            { isCancellationRequested: false, onCancellationRequested: jest.fn() }
        )),
        createWebviewPanel: jest.fn(),
        /*
            The explorer reports its load phase here as well as in the panel, so a load stays legible
            while the panel does not have focus. The item is the caller's to dispose, and these tests
            assert that it is.
        */
        createStatusBarItem: jest.fn().mockImplementation(() => ({ text: '', show: jest.fn(), dispose: jest.fn() }))
    },
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ProgressLocation: { Notification: 15, Window: 10, SourceControl: 1 },
    ConfigurationTarget: { Workspace: 2 },
    FileType: { Directory: 2, File: 1, SymbolicLink: 64 }
}), { virtual: true });

jest.mock('@salesforce/core', () => ({
    AuthInfo: { listAllAuthorizations: jest.fn() },
    StateAggregator: { clearInstance: jest.fn() },
    Org: { create: jest.fn() }
}));

import { AuthInfo } from '@salesforce/core';
import { NO_AUTHORIZED_ORGS_MESSAGE, ORG_ORGANIZATION_QUERY, ORG_TYPE_UNKNOWN_LABEL, SalesforceOrgService } from '../../SalesforceOrgService/SalesforceOrgService';

/*
    vscode's createQuickPick, answering on a later turn as the real one does: it accepts the item
    labelled acceptLabel once that item is offered, and is dismissed otherwise. busyHistory records
    every busy value assigned, so a test can see the picker opened busy and then filled.
*/
function buildFakeOrgQuickPick(fakeOptions: { acceptLabel?: string } = {}) {

    const acceptHandlers: (() => void)[] = [];
    const hideHandlers: (() => void)[] = [];
    let itemsValue: any[] = [];

    const fakeQuickPick: any = {
        busyHistory: [] as boolean[],
        selectedItems: [] as any[],
        placeholder: '',
        enabled: true,
        ignoreFocusOut: false,
        show: jest.fn(),
        dispose: jest.fn(),
        hide: jest.fn(() => hideHandlers.forEach(hideHandler => hideHandler())),
        onDidAccept: jest.fn((acceptHandler: () => void) => acceptHandlers.push(acceptHandler)),
        onDidHide: jest.fn((hideHandler: () => void) => hideHandlers.push(hideHandler))
    };

    Object.defineProperty(fakeQuickPick, 'busy', {
        get: () => fakeQuickPick.busyHistory.at(-1),
        set: (busyValue: boolean) => { fakeQuickPick.busyHistory.push(busyValue); }
    });

    Object.defineProperty(fakeQuickPick, 'items', {
        get: () => itemsValue,
        set: (offeredItems: any[]) => {
            itemsValue = offeredItems;
            const acceptedItem = offeredItems.find(offeredItem => offeredItem.label === fakeOptions.acceptLabel);
            if ( acceptedItem ) {
                setImmediate(() => {
                    fakeQuickPick.selectedItems = [acceptedItem];
                    acceptHandlers.forEach(acceptHandler => acceptHandler());
                });
            }
        }
    });

    (vscode.window as any).createQuickPick = jest.fn().mockReturnValue(fakeQuickPick);

    return fakeQuickPick;

}

import { RunFakerConfirmation } from '../../RunFakerConfirmation/RunFakerConfirmation';
import { ExtensionCommandService, RUN_AGAINST_ORG_ACTION_LABEL, PICKLIST_DEPENDENCY_EXPLORER_VIEW_TYPE, PREVIEW_FROM_METADATA_ACTION_LABEL, UPDATE_METADATA_ACTION_LABEL, DEPLOY_UPDATED_METADATA_ACTION_LABEL, VIEW_GENERATION_WARNING_DETAILS_ACTION_LABEL, VIEW_GENERATION_SUMMARY_ACTION_LABEL, OPEN_PICKLIST_DEPENDENCY_EXPLORER_ACTION_LABEL, REVEAL_IN_EXPLORER_ACTION_LABEL, OPEN_CONFIGURATION_FILE_ACTION_LABEL, OPEN_RECIPE_ACTION_LABEL, GENERATE_TREECIPE_PROGRESS_TITLE, GENERATE_TREECIPE_CANCELLED_MESSAGE, RECORD_TYPE_OPTIONS_TODO_MARKER, MAXIMUM_LISTED_BARE_RECORD_TYPE_VARIANT_LINES, SAVED_RECORD_TYPE_SELECTION_USED_MESSAGE } from "../ExtensionCommandService";
import { TreecipeSideBarService } from '../../TreecipeSideBarService/TreecipeSideBarService';
import { ConfigurationService } from "../../ConfigurationService/ConfigurationService";
import { RecordTypeSelectionConfiguration } from '../../RecordTypeSelectionService/RecordTypeSelectionConfiguration';
import { RecipeFakerServiceFactory } from '../../FakerRecipeProcessor/RecipeFakerServiceFactory';
import { ErrorHandlingService } from "../../ErrorHandlingService/ErrorHandlingService";
import { RecipeYamlScalar } from "../../RecipeYamlScalar/RecipeYamlScalar";
import { GlobalValueSetSingleton } from "../../GlobalValueSetSingleton/GlobalValueSetSingleton";
import { PicklistDependencyTestService, IPicklistDependencySpecDetail, IRecordTypePicklistDependencySpecDetail, IPicklistDependencySkippedField, IFrameworkScaffoldResult } from "../../PicklistDependencyTestService/PicklistDependencyTestService";
import { PicklistDependencyCheckService, PicklistDependencyTestRunCancelledError } from "../../PicklistDependencyCheckService/PicklistDependencyCheckService";
import { VSCodeWorkspaceService } from "../../VSCodeWorkspace/VSCodeWorkspaceService";
import {
    PicklistDependencyExplorerService,
    IPicklistDependencyExplorerViewModel,
    PICKLIST_DEPENDENCY_EXPLORER_LOAD_PHASES
} from "../../PicklistDependencyExplorerService/PicklistDependencyExplorerService";
import { PicklistDependencyManifestService } from "../../PicklistDependencyManifestService/PicklistDependencyManifestService";
import { PicklistDependencyMetadataWriterService } from "../../PicklistDependencyMetadataWriterService/PicklistDependencyMetadataWriterService";
import {
    RecipeCockpitService,
    RECIPE_COCKPIT_ISSUES_URL,
    RECIPE_COCKPIT_PREVIEW_WARNING_MESSAGE,
    RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL,
    ENABLE_RECIPE_COCKPIT_ACTION_LABEL,
    VIEW_RECIPE_COCKPIT_ISSUES_ACTION_LABEL
} from "../../RecipeCockpitService/RecipeCockpitService";
import { DirectoryProcessor, RecipeGenerationCancelledError } from "../../DirectoryProcessingService/DirectoryProcessor";
import { RecordTypeSelection } from '../../RecordTypeService/RecordTypeSelection';
import { CHANGE_RECORD_TYPES_ACTION_LABEL, SavedRecordTypeSelection } from '../../RecordTypeSelectionService/SavedRecordTypeSelection';
import { RecordTypeWrapper } from '../../ObjectInfoWrapper/RecordTypesWrapper';
import { FakerJSRecipeFakerService } from "../../RecipeFakerService.ts/FakerJSRecipeFakerService/FakerJSRecipeFakerService";
import { FakerJSRecipeProcessor } from "../../FakerRecipeProcessor/FakerJSRecipeProcessor/FakerJSRecipeProcessor";
import { SnowfakeryRecipeProcessor } from "../../FakerRecipeProcessor/SnowfakeryRecipeProcessor/SnowfakeryRecipeProcessor";
import { CollectionsApiService, INSERT_DATA_SET_ORG_PICKER_PLACEHOLDER } from "../../CollectionsApiService/CollectionsApiService";
import { RecordTypeService } from "../../RecordTypeService/RecordTypeService";
import { DatasetSourceService } from "../../DatasetSourceService/DatasetSourceService";

/*
    A complete IFrameworkScaffoldResult with every outcome empty, overridden per test.

    Written as a builder rather than object literals so that adding an outcome to the result does
    not mean editing every mock in this file -- which is how a new outcome ends up untested at the
    one call site that forgot it.
*/
const buildFrameworkScaffoldResult = (
    overrides: Partial<IFrameworkScaffoldResult> = {}
): IFrameworkScaffoldResult => ({
    scaffoldedClassNames: [],
    refreshedClassFilePaths: [],
    restoredMetaXmlClassNames: [],
    unavailableClassNames: [],
    symlinkedClassNames: [],
    duplicatedClassNames: [],
    refreshFailedClassNames: [],
    ...overrides
});

describe('ExtensionCommandService', () => {

    describe('generatePicklistDependencyTests', () => {

        const extensionPath = '/extension';
        const workspaceRoot = '/workspace';
        const classesDirectoryPath = '/workspace/force-app/main/default/classes';
        const specsClassFilePath = `${classesDirectoryPath}/SDTPLDSpecs.cls`;
        const perObjectSpecsClassFilePath = `${classesDirectoryPath}/SDTPLDSpecs_Dependency_Example_c.cls`;

        const specDetail: IPicklistDependencySpecDetail = {
            objectApiName: 'Dependency_Example__c',
            fieldApiName: 'Neighborhood__c',
            controllingFieldApiName: 'City__c',
            expectations: [{ controllingValue: 'cle', dependentValues: ['ohiocity'] }]
        };

        const specsTestClassFilePath = `${classesDirectoryPath}/SDTPLDSpecsTest.cls`;
        const manifestFilePath = `${workspaceRoot}/treecipe/PicklistDependencySpecs/manifest.json`;

        let extensionCommandService: ExtensionCommandService;
        let writeSpecsClassFilesSpy: jest.SpyInstance;
        let writeSpecsTestClassFilesSpy: jest.SpyInstance;
        let writeSpecsTestSuiteFileSpy: jest.SpyInstance;
        let writeManifestSpy: jest.SpyInstance;
        let writeGenerationSummaryDocumentSpy: jest.SpyInstance;
        let handleCapturedErrorSpy: jest.SpyInstance;

        const generationSummaryFilePath = `${workspaceRoot}/treecipe/PicklistDependencySpecs/generation-summary.md`;

        /*
            The run report moved OUT of the toast and into this document, so what the run has to say
            is asserted where it is now written. The builder that produces it is the real one -- only
            the write is stubbed, for the same reason every other writer in this describe is.
        */
        function getWrittenGenerationSummaryMarkdown(): string {
            return String(writeGenerationSummaryDocumentSpy.mock.calls[0][1]);
        }

        function stubCollectionResult(specDetails: IPicklistDependencySpecDetail[],
                                        skippedFieldWarnings: string[] = [],
                                        recordTypeSpecDetails: IRecordTypePicklistDependencySpecDetail[] = [],
                                        skippedFields: IPicklistDependencySkippedField[] = []) {
            jest.spyOn(PicklistDependencyTestService, 'collectSpecDetailsByObjectsDirectory')
                .mockResolvedValue({ specDetails, recordTypeSpecDetails, skippedFieldWarnings, skippedFields });
        }

        beforeEach(() => {

            /*
                The jest.fn instances inside the vscode module factory are created once for the
                module, so restoreMocks does not clear them -- without this, calls and queued
                resolved values leak from one test into the next. clearAllMocks covers every mock
                in the factory rather than only the two this suite currently asserts on.
            */
            jest.clearAllMocks();

            extensionCommandService = new ExtensionCommandService();

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(workspaceRoot);
            jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
            jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);
            jest.spyOn(ConfigurationService, 'getObjectsPathFromTreecipeJSONConfiguration').mockReturnValue('./force-app/main/default/objects');

            jest.spyOn(PicklistDependencyTestService, 'resolveDefaultPackageDirectoryPath').mockReturnValue('/workspace/force-app');
            jest.spyOn(PicklistDependencyTestService, 'getClassesDirectoryPath').mockReturnValue(classesDirectoryPath);
            jest.spyOn(PicklistDependencyTestService, 'getSpecsClassFilePath').mockReturnValue(specsClassFilePath);
            jest.spyOn(PicklistDependencyTestService, 'getSpecsTestClassFilePath').mockReturnValue(specsTestClassFilePath);
            jest.spyOn(PicklistDependencyTestService, 'getSourceApiVersion').mockReturnValue('64.0');
            jest.spyOn(PicklistDependencyTestService, 'scaffoldMissingFrameworkClasses')
                .mockReturnValue(buildFrameworkScaffoldResult({}));

            writeSpecsClassFilesSpy = jest.spyOn(PicklistDependencyTestService, 'writeSpecsClassFiles').mockReturnValue({
                aggregatorClassFilePath: specsClassFilePath,
                perObjectClassFilePathsByObjectApiName: { 'Dependency_Example__c': perObjectSpecsClassFilePath },
                removedStaleClassFilePaths: []
            });
            jest.spyOn(PicklistDependencyTestService, 'detectLegacyGeneratedArtifacts').mockReturnValue([]);
            writeSpecsTestClassFilesSpy = jest.spyOn(PicklistDependencyTestService, 'writeSpecsTestClassFiles').mockReturnValue(specsTestClassFilePath);
            writeSpecsTestSuiteFileSpy = jest.spyOn(PicklistDependencyTestService, 'writeSpecsTestSuiteFile')
                .mockReturnValue('/workspace/force-app/main/default/testSuites/SDTPicklistDependencyTests.testSuite-meta.xml');

            /*
                Stubbed for the same reason every other writer here is: this describe drives the real
                command against a workspace root that does not exist on disk, so an unstubbed write
                would be a genuine filesystem write to "/workspace". That throws for any user who
                cannot create a directory at the filesystem root -- which is every CI runner, while
                passing locally for anyone running as root. The failure then lands in the command's
                catch and every later assertion in this describe sees a call that never happened.
            */
            writeManifestSpy = jest.spyOn(PicklistDependencyManifestService, 'writeManifest').mockReturnValue(manifestFilePath);
            writeGenerationSummaryDocumentSpy = jest.spyOn(PicklistDependencyTestService, 'writeGenerationSummaryDocument')
                .mockReturnValue(generationSummaryFilePath);
            jest.spyOn(VSCodeWorkspaceService, 'showMarkdownPreview').mockResolvedValue(undefined);
            jest.spyOn(PicklistDependencyManifestService, 'buildSourceFingerprint').mockReturnValue('stub-fingerprint');
            handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

            // THE OBJECTS DIRECTORY EXISTS AND NOTHING HAS BEEN GENERATED YET UNLESS A TEST SAYS OTHERWISE
            jest.spyOn(fs, 'existsSync').mockImplementation((checkedPath: any) => {
                return String(checkedPath).includes('objects');
            });

            /*
                Generation now OFFERS to run against an org. Declining is the default here so the
                existing generation assertions stay about generation, and the tests that care about
                the continuation opt into it explicitly.
            */
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(undefined);
            (AuthInfo.listAllAuthorizations as jest.Mock).mockResolvedValue([
                { username: 'dev@example.com', aliases: ['devHub'] }
            ]);

        });

        /*
            A dependent picklist can take its values from a GLOBAL value set, whose values live in a
            "globalValueSets" sibling of the objects directory rather than in the field file. Only
            recipe generation used to read them, so spec generation saw such a field as having no
            declared values at all.
        */
        /*
            Asserted on the singleton's RESULTING STATE rather than on initialize's argument tuple.
            The first version of this test mocked initialize away and asserted the arguments it was
            called with -- which locked in a second argument of false, the value that makes
            initialize return before doing any work. It could never have failed on the bug it was
            written to cover. What matters is that the sets are actually loaded by the time specs
            are collected, so that is what is asserted.
        */
        test('given the generate command, actually loads the global value sets beside the objects directory', async () => {

            stubCollectionResult([specDetail]);

            const globalValueSetSingleton = GlobalValueSetSingleton.getInstance();

            /*
                A REAL globalValueSets DIRECTORY HOLDING ONE SET, READ THROUGH THE SAME CALL THE
                COMMAND MAKES. Scoped with "Once" and a path-aware existsSync: the vscode module
                factory's jest.fn instances are shared for the whole file and the suite's
                beforeEach only clears CALLS, not implementations, so an unscoped mockResolvedValue
                here leaks into every later test.
            */
            jest.spyOn(fs, 'existsSync').mockImplementation((checkedPath: any) => {
                const checkedPathText = String(checkedPath);
                return checkedPathText.includes('objects') || checkedPathText.includes('globalValueSets');
            });
            (vscode.workspace.fs.readDirectory as jest.Mock).mockResolvedValueOnce([
                ['SDT_Territory_Values.globalValueSet-meta.xml', 1]
            ]);
            jest.spyOn(globalValueSetSingleton, 'getGlobalValueSetPicklistXMLFileContent').mockResolvedValue(`<?xml version="1.0" encoding="UTF-8"?>
<GlobalValueSet xmlns="http://soap.sforce.com/2006/04/metadata">
    <customValue>
        <fullName>Territory_North</fullName>
        <default>false</default>
        <label>Territory North</label>
    </customValue>
    <masterLabel>SDT Territory Values</masterLabel>
</GlobalValueSet>`);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const picklistValuesByGlobalValueSetName = globalValueSetSingleton.getPicklistValueMaps();

            expect(picklistValuesByGlobalValueSetName).toBeTruthy();
            expect(picklistValuesByGlobalValueSetName['SDT_Territory_Values']).toEqual(['Territory_North']);

        });

        test('given record type scoped specs collected, hands them to the writer and says where they live', async () => {

            const recordTypeSpecDetail: IRecordTypePicklistDependencySpecDetail = {
                objectApiName: 'Dependency_Example__c',
                fieldApiName: 'Neighborhood__c',
                controllingFieldApiName: 'City__c',
                recordTypeDeveloperName: 'Cleveland_Only',
                expectations: [{ controllingValue: 'cle', dependentValues: ['ohiocity'], forbiddenValues: [] }]
            };

            stubCollectionResult([specDetail], [], [recordTypeSpecDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            /*
                The fifth argument is the plan built for the pre-write preview. Passing it is what
                makes "what was previewed is what gets written" structural rather than a property of
                the plan builder happening to be pure -- and it stops every object's Apex body being
                built a second time.
            */
            expect(writeSpecsClassFilesSpy).toHaveBeenCalledWith(
                classesDirectoryPath,
                [specDetail],
                '64.0',
                [recordTypeSpecDetail],
                expect.objectContaining({ plannedFiles: expect.any(Array), staleClassFilePaths: expect.any(Array) }),
                expect.objectContaining({ report: expect.any(Function), isCancellationRequested: expect.any(Function) })
            );

            /*
                The scoped specs are deployable but not asserted by the generated test class, so the
                summary has to say so -- otherwise a user would reasonably read a green check run as
                covering them.
            */
            const generationSummaryMarkdown = getWrittenGenerationSummaryMarkdown();
            expect(generationSummaryMarkdown).toContain('**1** record-type-scoped spec(s)');
            expect(generationSummaryMarkdown).toContain('allRecordTypeScoped()');
            expect(generationSummaryMarkdown).toContain('**not** asserted by');

        });

        test('given dependent picklists found, writes the specs class and reports the destination', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            /*
                The collected spec details are handed to the writer, which owns turning them into one
                class per object. Asserting on the details rather than on emitted markup keeps this
                test about the command's wiring; the emitted Apex is asserted where it is built.
            */
            expect(writeSpecsClassFilesSpy).toHaveBeenCalledWith(
                classesDirectoryPath,
                [specDetail],
                '64.0',
                [],
                expect.objectContaining({ plannedFiles: expect.any(Array), staleClassFilePaths: expect.any(Array) }),
                expect.objectContaining({ report: expect.any(Function), isCancellationRequested: expect.any(Function) })
            );
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

            /*
                The counts are the one thing short enough for a toast that truncates; the destination
                is reported in the document, which is why it is asserted there.
            */
            const informationMessage = (vscode.window.showInformationMessage as jest.Mock).mock.calls[0][0];
            expect(informationMessage).toContain('1 picklist dependency spec(s)');
            expect(informationMessage).toContain('1 per-object class(es)');

            expect(getWrittenGenerationSummaryMarkdown()).toContain(classesDirectoryPath);

        });

        test('given a workspace carrying classes from an earlier version, warns naming what to delete', async () => {

            stubCollectionResult([specDetail]);

            const legacyFrameworkDirectoryPath = `${classesDirectoryPath}/PicklistDependencyFramework`;
            jest.spyOn(PicklistDependencyTestService, 'detectLegacyGeneratedArtifacts').mockReturnValue([legacyFrameworkDirectoryPath]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const warningMessages = (VSCodeWorkspaceService.showWarningMessage as jest.Mock).mock.calls.map(warningCall => String(warningCall[0]));
            const legacyWarning = warningMessages.find(warningMessage => warningMessage.includes(legacyFrameworkDirectoryPath));

            expect(legacyWarning).toBeDefined();
            expect(legacyWarning).toContain('SFTreecipePicklistDependencySpecs');
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        test('given no legacy classes, does not warn about them', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const warningMessages = (VSCodeWorkspaceService.showWarningMessage as jest.Mock).mock.calls.map(warningCall => String(warningCall[0]));

            expect(warningMessages.some(warningMessage => warningMessage.includes('earlier Treecipe version'))).toBeFalse();

        });

        test('given stale per-object classes removed, names them in the generation summary', async () => {

            stubCollectionResult([specDetail]);

            jest.spyOn(PicklistDependencyTestService, 'writeSpecsClassFiles').mockReturnValue({
                aggregatorClassFilePath: specsClassFilePath,
                perObjectClassFilePathsByObjectApiName: { 'Dependency_Example__c': perObjectSpecsClassFilePath },
                removedStaleClassFilePaths: [`${classesDirectoryPath}/SDTPLDSpecs_Retired_Object_c.cls`]
            });

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const generationSummaryMarkdown = getWrittenGenerationSummaryMarkdown();

            expect(generationSummaryMarkdown).toContain('SDTPLDSpecs_Retired_Object_c.cls');
            expect(generationSummaryMarkdown).toContain('no longer declaring a');

        });

        test('given dependent picklists found, also writes the IsTest class that asserts the specs', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeSpecsTestClassFilesSpy).toHaveBeenCalledWith(
                classesDirectoryPath,
                expect.stringContaining('@IsTest'),
                '64.0'
            );

            const emittedTestClassBody = writeSpecsTestClassFilesSpy.mock.calls[0][1];
            expect(emittedTestClassBody).toContain('private class SDTPLDSpecsTest {');
            expect(emittedTestClassBody).toContain('static void Dependency_Example_c_picklistDependenciesMatchSourceMetadata()');
            expect(emittedTestClassBody).toContain('static void specRegistryIsNotEmpty()');

            expect(getWrittenGenerationSummaryMarkdown()).toContain('SDTPLDSpecsTest.cls');

        });

        test('given dependent picklists found, registers the test class in the generated Apex test suite', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeSpecsTestSuiteFileSpy).toHaveBeenCalledWith(
                classesDirectoryPath,
                expect.stringContaining('<testClassName>SDTPLDSpecsTest</testClassName>')
            );

            const emittedTestSuiteContent = writeSpecsTestSuiteFileSpy.mock.calls[0][1];
            expect(emittedTestSuiteContent).toContain('<ApexTestSuite xmlns="http://soap.sforce.com/2006/04/metadata">');

            // THE SUITE IS THE HANDLE A PIPELINE ADDRESSES, SO THE RUN REPORT HAS TO NAME IT
            expect(getWrittenGenerationSummaryMarkdown()).toContain('SDTPicklistDependencyTests');

        });

        /*
            A suite is a grouping a team curates. Resetting it to just the generated member on every
            regeneration would silently delete whatever else they had registered in it.
        */
        test('given a suite already carrying a hand added member, keeps it rather than resetting the file', async () => {

            stubCollectionResult([specDetail]);

            jest.spyOn(PicklistDependencyTestService, 'buildTestSuiteContentByClassesDirectory')
                .mockReturnValue({
                    content: PicklistDependencyTestService.buildTestSuiteXml(['SDTPLDSpecsTest', 'TeamOwnedPicklistTest']),
                    isExistingFileUnparseable: false,
                    isExistingFileUnreadable: false
                });

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const emittedTestSuiteContent = writeSpecsTestSuiteFileSpy.mock.calls[0][1];

            expect(emittedTestSuiteContent).toContain('<testClassName>TeamOwnedPicklistTest</testClassName>');
            expect(emittedTestSuiteContent).toContain('<testClassName>SDTPLDSpecsTest</testClassName>');

        });

        test('given a suite file it cannot read, warns that the tests are not registered rather than replacing it', async () => {

            stubCollectionResult([specDetail]);

            jest.spyOn(PicklistDependencyTestService, 'buildTestSuiteContentByClassesDirectory')
                .mockReturnValue({ content: 'not a suite at all', isExistingFileUnparseable: true, isExistingFileUnreadable: false });

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            // THE FILE IS WRITTEN BACK AS ITSELF, WHICH THE CONTENT COMPARISON MAKES A NO-OP
            expect(writeSpecsTestSuiteFileSpy).toHaveBeenCalledWith(classesDirectoryPath, 'not a suite at all');

            expect(VSCodeWorkspaceService.showWarningMessage).toHaveBeenCalledWith(
                expect.stringContaining('NOT registered')
            );

        });

        test('after generating, offers to deploy and run against an org', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const offerCall = (vscode.window.showInformationMessage as jest.Mock).mock.calls[0];
            expect(offerCall[0]).toContain('Deploy and run them against an org now?');
            expect(offerCall[1]).toBe(RUN_AGAINST_ORG_ACTION_LABEL);

        });

        test('offers the summary and the explorer alongside the deploy offer', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const offerCall = (vscode.window.showInformationMessage as jest.Mock).mock.calls[0];

            // THE DEPLOY OFFER STAYS THE PRIMARY ACTION -- THE NEW BUTTONS ARE ADDED AFTER IT, NOT AHEAD OF IT
            expect(offerCall[1]).toBe(RUN_AGAINST_ORG_ACTION_LABEL);
            expect(offerCall).toContain(VIEW_GENERATION_SUMMARY_ACTION_LABEL);
            expect(offerCall).toContain(OPEN_PICKLIST_DEPENDENCY_EXPLORER_ACTION_LABEL);

        });

        test('given the summary document could not be written, offers no button for it and still reports the run', async () => {

            stubCollectionResult([specDetail]);
            writeGenerationSummaryDocumentSpy.mockImplementation(() => {
                throw new Error('EACCES: permission denied');
            });

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const offerCall = (vscode.window.showInformationMessage as jest.Mock).mock.calls[0];

            expect(offerCall[0]).toContain('Generated 1 picklist dependency spec(s)');
            expect(offerCall).not.toContain(VIEW_GENERATION_SUMMARY_ACTION_LABEL);

            /*
                The Apex, the suite and the manifest were all written before this failed, so the run
                is a success that could not write its own report -- not a failed generation.
            */
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();
            expect(writeSpecsClassFilesSpy).toHaveBeenCalled();

            const warningMessages = (VSCodeWorkspaceService.showWarningMessage as jest.Mock).mock.calls.map(warningCall => String(warningCall[0]));
            expect(warningMessages.some(warningMessage => warningMessage.includes('summary document could not be written'))).toBeTrue();

        });

        test('given View Summary chosen, opens the document in preview and puts the deploy offer again', async () => {

            stubCollectionResult([specDetail]);
            (vscode.window.showInformationMessage as jest.Mock)
                .mockResolvedValueOnce(VIEW_GENERATION_SUMMARY_ACTION_LABEL)
                .mockResolvedValue(undefined);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(VSCodeWorkspaceService.showMarkdownPreview).toHaveBeenCalledWith(generationSummaryFilePath);

            /*
                Reading the run does not cost the deploy offer -- it is put again rather than the
                command ending on the click that opened the document.
            */
            const followUpOfferCall = (vscode.window.showInformationMessage as jest.Mock).mock.calls[1];
            expect(followUpOfferCall[0]).toContain('Deploy the generated picklist dependency specs');
            expect(followUpOfferCall).toContain(RUN_AGAINST_ORG_ACTION_LABEL);

            // OFFERED ONCE: THE FOLLOW UP CANNOT RE-OPEN WHAT WAS JUST OPENED, WHICH IS WHAT ENDS THE LOOP
            expect(followUpOfferCall).not.toContain(VIEW_GENERATION_SUMMARY_ACTION_LABEL);

        });

        test('given Open Explorer chosen, runs the explorer command and puts the deploy offer again', async () => {

            stubCollectionResult([specDetail]);
            (vscode.window.showInformationMessage as jest.Mock)
                .mockResolvedValueOnce(OPEN_PICKLIST_DEPENDENCY_EXPLORER_ACTION_LABEL)
                .mockResolvedValue(undefined);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(vscode.commands.executeCommand).toHaveBeenCalledWith('treecipe.openPicklistDependencyExplorer');

            const followUpOfferCall = (vscode.window.showInformationMessage as jest.Mock).mock.calls[1];
            expect(followUpOfferCall).toContain(RUN_AGAINST_ORG_ACTION_LABEL);

        });

        test('given the summary read first, the deploy still runs when it is then accepted', async () => {

            stubCollectionResult([specDetail]);
            (vscode.window.showInformationMessage as jest.Mock)
                .mockResolvedValueOnce(VIEW_GENERATION_SUMMARY_ACTION_LABEL)
                .mockResolvedValue(RUN_AGAINST_ORG_ACTION_LABEL);
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue('Deploy and Run');

            jest.spyOn(SalesforceOrgService, 'promptForAuthorizedOrg').mockResolvedValue({ targetOrgIdentifier: 'devHub', username: 'dev@example.com', alias: 'devHub' });
            jest.spyOn(VSCodeWorkspaceService, 'showPicklistDependencyCheckReport').mockImplementation(() => undefined);
            jest.spyOn(PicklistDependencyCheckService, 'writeCheckResultArtifacts').mockReturnValue('/workspace/treecipe/PicklistDependencyResults/check-devHub-x');
            jest.spyOn(PicklistDependencyCheckService, 'assertDeployableClassesExist')
                .mockReturnValue([`${classesDirectoryPath}/SDTPLDSpecsTest.cls`]);

            const deploySpy = jest.spyOn(PicklistDependencyCheckService, 'deployPicklistDependencyClasses')
                .mockResolvedValue('Deployed 8 component(s) to the target org.');
            jest.spyOn(PicklistDependencyCheckService, 'runPicklistDependencyTests')
                .mockResolvedValue({ passed: true, failureCount: 0, methodOutcomes: [{ methodName: 'specRegistryIsNotEmpty', passed: true }] });

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(deploySpy).toHaveBeenCalled();

        });

        /*
            The warnings keep their own path: a skipped field is not part of the success report, and
            folding it into the summary document would be the roll-up rolled back up.
        */
        test('given skipped fields, still offers View Details beside the new buttons', async () => {

            stubCollectionResult([specDetail], [], [], [
                {
                    objectApiName: 'Dependency_Example__c',
                    fieldApiName: 'Thing__c',
                    warning: 'Skipped "Thing__c": no valueSettings.',
                    reason: 'noValueSettings' as any
                }
            ]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const offerCall = (vscode.window.showInformationMessage as jest.Mock).mock.calls[0];

            expect(offerCall).toContain(VIEW_GENERATION_WARNING_DETAILS_ACTION_LABEL);
            expect(offerCall).toContain(VIEW_GENERATION_SUMMARY_ACTION_LABEL);
            expect(offerCall[0]).toContain('field(s) skipped');

        });

        test('writes the summary document beside the manifest, never into a package directory', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const writtenSpecsFolderPath = String(writeGenerationSummaryDocumentSpy.mock.calls[0][0]);

            expect(writtenSpecsFolderPath).toContain(path.join('treecipe', 'PicklistDependencySpecs'));
            expect(writtenSpecsFolderPath).not.toContain('force-app');

        });

        /*
            The document is opened on a successful run, not only when the button is clicked -- the
            run report is what the user is left looking at once generation finishes.
        */
        test('opens the summary document after generating, without waiting for the button', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(VSCodeWorkspaceService.showMarkdownPreview).toHaveBeenCalledWith(generationSummaryFilePath);

            // THE SPEC CLASS FIRST, THEN THE SUMMARY, SO THE REPORT IS WHAT ENDS UP IN FRONT
            const openClassCallOrder = (VSCodeWorkspaceService.openFileInEditor as jest.Mock).mock.invocationCallOrder[0];
            const openSummaryCallOrder = (VSCodeWorkspaceService.showMarkdownPreview as jest.Mock).mock.invocationCallOrder[0];
            expect(openClassCallOrder).toBeLessThan(openSummaryCallOrder);

        });

        test('given no summary document was written, opens nothing and still reports the run', async () => {

            stubCollectionResult([specDetail]);
            writeGenerationSummaryDocumentSpy.mockImplementation(() => {
                throw new Error('EACCES: permission denied');
            });

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(VSCodeWorkspaceService.showMarkdownPreview).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        /*
            A preview that will not open -- the built-in markdown extension disabled -- is a failed
            VIEW of a generation that succeeded. Unguarded, the rejection would reach the command's
            catch and report a completed run as an error.
        */
        test('given the summary preview cannot open, the run is still reported as a success', async () => {

            stubCollectionResult([specDetail]);
            (VSCodeWorkspaceService.showMarkdownPreview as jest.Mock).mockRejectedValue(new Error('command not found'));

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();
            expect(writeSpecsClassFilesSpy).toHaveBeenCalled();

            // THE DEPLOY OFFER STILL ARRIVES: A FAILED OPEN MUST NOT SWALLOW THE REST OF THE RUN
            expect((vscode.window.showInformationMessage as jest.Mock).mock.calls[0][0])
                .toContain('Deploy and run them against an org now?');

        });

        test('given an inspect action throws, warns and puts the deploy offer again rather than failing the command', async () => {

            stubCollectionResult([specDetail]);
            (vscode.window.showInformationMessage as jest.Mock)
                .mockResolvedValueOnce(OPEN_PICKLIST_DEPENDENCY_EXPLORER_ACTION_LABEL)
                .mockResolvedValue(undefined);
            /*
                Scoped with "Once": the jest.fn instances in the vscode module factory are created
                for the whole module and clearAllMocks clears CALLS, not implementations, so an
                unscoped rejection here leaks into every later test that opens a diff.
            */
            (vscode.commands.executeCommand as jest.Mock).mockRejectedValueOnce(new Error('explorer unavailable'));

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

            const warningMessages = (VSCodeWorkspaceService.showWarningMessage as jest.Mock).mock.calls.map(warningCall => String(warningCall[0]));
            expect(warningMessages.some(warningMessage => warningMessage.includes('could not be opened'))).toBeTrue();

            // THE OFFER IS PUT AGAIN, SO A FAILED VIEW DOES NOT COST THE DEPLOY
            const followUpOfferCall = (vscode.window.showInformationMessage as jest.Mock).mock.calls[1];
            expect(followUpOfferCall).toContain(RUN_AGAINST_ORG_ACTION_LABEL);

        });

        /*
            A catch binding is implicitly any under this tsconfig, so reading .message off a thrown
            non-Error would throw again INSIDE the catch -- escalating exactly the failure the block
            exists to contain.
        */
        test('given a non-Error thrown by the summary write, still contains it rather than failing the run', async () => {

            stubCollectionResult([specDetail]);
            writeGenerationSummaryDocumentSpy.mockImplementation(() => {
                // eslint-disable-next-line no-throw-literal
                throw 'disk gone';
            });

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

            const warningMessages = (VSCodeWorkspaceService.showWarningMessage as jest.Mock).mock.calls.map(warningCall => String(warningCall[0]));
            expect(warningMessages.some(warningMessage => warningMessage.includes('disk gone'))).toBeTrue();

        });

        test('writes the summary document as a sibling of the manifest it just wrote', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const writtenSummaryFolderPath = String(writeGenerationSummaryDocumentSpy.mock.calls[0][0]);
            const writtenManifestFilePath = String(writeManifestSpy.mock.results[0].value);

            expect(writtenSummaryFolderPath).toBe(path.dirname(writtenManifestFilePath));

        });

        test('given the offer is dismissed, generation still stands and nothing is deployed', async () => {

            stubCollectionResult([specDetail]);
            const deploySpy = jest.spyOn(PicklistDependencyCheckService, 'deployPicklistDependencyClasses');
            const runSpy = jest.spyOn(PicklistDependencyCheckService, 'runPicklistDependencyTests');

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeSpecsClassFilesSpy).toHaveBeenCalled();
            expect(deploySpy).not.toHaveBeenCalled();
            expect(runSpy).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        /*
            The manifest is the artifact the Explorer reads, so a generation that wrote the Apex and
            not the manifest would leave the panel describing the previous run's specs. Asserting the
            write happens -- and lands under treecipe/ rather than in the package directory, where a
            stray json breaks "sf project deploy" -- is what pins that down.
        */
        test('writes the spec manifest under the treecipe directory, from the same run as the Apex', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeManifestSpy).toHaveBeenCalled();

            const [specsFolderPathArgument, manifestArgument] = writeManifestSpy.mock.calls[0];

            expect(specsFolderPathArgument).toContain('treecipe');
            expect(specsFolderPathArgument).toContain('PicklistDependencySpecs');
            expect(specsFolderPathArgument).not.toContain('classes');

            expect(manifestArgument.objects).toHaveLength(1);
            expect(manifestArgument.objects[0].objectApiName).toBe('Dependency_Example__c');

        });

        test('given the offer is accepted, deploys and runs without asking whether the class is already there', async () => {

            stubCollectionResult([specDetail]);
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(RUN_AGAINST_ORG_ACTION_LABEL);
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue('Deploy and Run');

            jest.spyOn(SalesforceOrgService, 'promptForAuthorizedOrg').mockResolvedValue({ targetOrgIdentifier: 'devHub', username: 'dev@example.com', alias: 'devHub' });
            jest.spyOn(VSCodeWorkspaceService, 'showPicklistDependencyCheckReport').mockImplementation(() => undefined);
            jest.spyOn(PicklistDependencyCheckService, 'writeCheckResultArtifacts').mockReturnValue('/workspace/treecipe/PicklistDependencyResults/check-devHub-x');

            const isDeployedSpy = jest.spyOn(PicklistDependencyCheckService, 'isSpecsTestSuiteDeployedInOrg');

            // GENERATION JUST WROTE THESE CLASSES, SO THEY ARE ON DISK BY DEFINITION
            jest.spyOn(PicklistDependencyCheckService, 'assertDeployableClassesExist')
                .mockReturnValue([`${classesDirectoryPath}/SDTPLDSpecsTest.cls`]);

            const deploySpy = jest.spyOn(PicklistDependencyCheckService, 'deployPicklistDependencyClasses')
                .mockResolvedValue('Deployed 8 component(s) to the target org.');
            const runSpy = jest.spyOn(PicklistDependencyCheckService, 'runPicklistDependencyTests')
                .mockResolvedValue({ passed: true, failureCount: 0, methodOutcomes: [{ methodName: 'specRegistryIsNotEmpty', passed: true }] });

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(deploySpy).toHaveBeenCalledWith(classesDirectoryPath, 'devHub', expect.any(Function));
            expect(runSpy).toHaveBeenCalledWith('devHub', expect.any(Function));

            /*
                The classes were just rewritten, so the org copy is stale by definition -- checking
                whether the test class is "already deployed" would run yesterday's contract.
            */
            expect(isDeployedSpy).not.toHaveBeenCalled();

        });

        test('given the offer is accepted but no org is picked, deploys nothing', async () => {

            stubCollectionResult([specDetail]);
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(RUN_AGAINST_ORG_ACTION_LABEL);
            jest.spyOn(SalesforceOrgService, 'promptForAuthorizedOrg').mockResolvedValue(undefined);

            const deploySpy = jest.spyOn(PicklistDependencyCheckService, 'deployPicklistDependencyClasses');

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeSpecsClassFilesSpy).toHaveBeenCalled();
            expect(deploySpy).not.toHaveBeenCalled();

        });

        test('given zero dependent picklists, writes neither the specs class nor the test class', async () => {

            stubCollectionResult([]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeSpecsClassFilesSpy).not.toHaveBeenCalled();
            expect(writeSpecsTestClassFilesSpy).not.toHaveBeenCalled();

        });

        test('given zero dependent picklists, shows an informational message and writes nothing', async () => {

            stubCollectionResult([]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeSpecsClassFilesSpy).not.toHaveBeenCalled();
            expect((vscode.window.showInformationMessage as jest.Mock).mock.calls[0][0]).toContain('No dependent picklists were found');

        });

        test('given an objects path outside the workspace, reads no metadata, writes nothing and names the configured value', async () => {

            stubCollectionResult([specDetail]);
            (ConfigurationService.getObjectsPathFromTreecipeJSONConfiguration as jest.Mock).mockReturnValue('./../../.ssh');

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(PicklistDependencyTestService.collectSpecDetailsByObjectsDirectory).not.toHaveBeenCalled();
            expect(writeSpecsClassFilesSpy).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy.mock.calls[0][0].message).toContain('"salesforceObjectsPath" in treecipe.config.json is "./../../.ssh", which is outside this workspace.');

        });

        test('given a missing objects directory, reports an actionable error and writes nothing', async () => {

            stubCollectionResult([specDetail]);
            jest.spyOn(fs, 'existsSync').mockReturnValue(false);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeSpecsClassFilesSpy).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy).toHaveBeenCalled();

            const capturedError = handleCapturedErrorSpy.mock.calls[0][0];
            expect(capturedError.message).toContain('No objects directory found');
            expect(handleCapturedErrorSpy.mock.calls[0][1]).toBe('generatePicklistDependencyTests');

        });

        /*
            The pre-write report replaced a blanket "these files already exist" modal. The
            difference that matters: the old prompt fired on the mere PRESENCE of generated files,
            so it fired on runs that would have written identical bytes, and it could not say what
            was about to change. These tests pin the new gate -- something is actually lost -- and
            the escape hatches out of it.
        */
        function stubExistingGeneratedFilesWithContent(existingFileContent: string) {

            jest.spyOn(fs, 'existsSync').mockImplementation((checkedPath: any) => !String(checkedPath).includes('globalValueSets'));

            // THE CLASSES DIRECTORY NOW READS AS PRESENT, SO THE STALE CLASS SWEEP ACTUALLY LISTS IT
            jest.spyOn(fs, 'readdirSync').mockReturnValue([] as any);

            jest.spyOn(fs, 'readFileSync').mockImplementation((readPath: any, ...readArguments: any[]) => {

                const readPathText = String(readPath);
                if ( readPathText.includes('classes') && (readPathText.endsWith('.cls') || readPathText.endsWith('-meta.xml')) ) {
                    return existingFileContent;
                }

                return (jest.requireActual('fs') as typeof fs).readFileSync(readPath, ...readArguments);

            });

        }

        test('given generated specs that would be replaced and a cancelled prompt, writes nothing', async () => {

            stubCollectionResult([specDetail]);
            stubExistingGeneratedFilesWithContent('// A HAND EDITED SPEC THAT REGENERATION WOULD REPLACE');
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
                expect.stringContaining('Overwritten:'),
                { modal: true },
                'Generate',
                'Show Diff'
            );
            expect(writeSpecsClassFilesSpy).not.toHaveBeenCalled();

        });

        test('given generated specs that would be replaced and a confirmed prompt, writes the file', async () => {

            stubCollectionResult([specDetail]);
            stubExistingGeneratedFilesWithContent('// A HAND EDITED SPEC THAT REGENERATION WOULD REPLACE');
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue('Generate');

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeSpecsClassFilesSpy).toHaveBeenCalled();

        });

        test('given nothing on disk yet, writes without prompting at all', async () => {

            // THE SUITE DEFAULT ALREADY MEANS "THE OBJECTS DIRECTORY EXISTS, NOTHING IS GENERATED YET"
            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const modalPrompts = (vscode.window.showWarningMessage as jest.Mock).mock.calls.filter(
                call => call[1] && call[1].modal
            );

            expect(modalPrompts).toHaveLength(0);
            expect(writeSpecsClassFilesSpy).toHaveBeenCalled();

        });

        test('given generated files already matching this metadata, neither prompts nor shows a diff', async () => {

            stubCollectionResult([specDetail]);

            /*
                The plan is built from the same functions the writer uses, so handing back exactly
                what would be written is what "unchanged" means. Reading it out of the plan rather
                than restating the Apex keeps this test about the no-op guarantee.
            */
            const proposedContentByFilePath: Record<string, string> = {};
            const realBuildPlannedSpecsFile = PicklistDependencyTestService.buildPlannedSpecsFile.bind(PicklistDependencyTestService);
            jest.spyOn(PicklistDependencyTestService, 'buildPlannedSpecsFile').mockImplementation(
                (filePath: string, proposedContent: string, objectApiName?: string) => {
                    proposedContentByFilePath[filePath] = proposedContent;
                    return { ...realBuildPlannedSpecsFile(filePath, proposedContent, objectApiName), changeType: 'unchanged' as const };
                }
            );

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const modalPrompts = (vscode.window.showWarningMessage as jest.Mock).mock.calls.filter(
                call => call[1] && call[1].modal
            );

            expect(modalPrompts).toHaveLength(0);
            expect(vscode.commands.executeCommand).not.toHaveBeenCalledWith('vscode.diff', expect.anything(), expect.anything(), expect.anything());
            expect(Object.keys(proposedContentByFilePath).length).toBeGreaterThan(0);

        });

        test('given a request to see the diff, opens it against the file on disk and then still asks', async () => {

            stubCollectionResult([specDetail]);
            stubExistingGeneratedFilesWithContent('// A HAND EDITED SPEC THAT REGENERATION WOULD REPLACE');

            (vscode.window.showWarningMessage as jest.Mock)
                .mockResolvedValueOnce('Show Diff')
                .mockResolvedValueOnce('Generate');
            (vscode.window.showQuickPick as jest.Mock).mockImplementation(async (quickPickItems: any[]) => quickPickItems[0]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const diffCall = (vscode.commands.executeCommand as jest.Mock).mock.calls.find(call => call[0] === 'vscode.diff');
            expect(diffCall).toBeDefined();

            // THE ON DISK FILE IS THE LEFT HAND SIDE, SO THE DIFF READS AS "WHAT WOULD CHANGE"
            expect(diffCall[1].fsPath).toContain('classes');

            // ASKING FOR THE DIFF IS NOT A DECISION -- THE PROMPT COMES BACK, AND ONLY THEN IS ANYTHING WRITTEN
            expect(vscode.window.showWarningMessage).toHaveBeenCalledTimes(2);
            expect(writeSpecsClassFilesSpy).toHaveBeenCalled();

        });

        /*
            A VS Code modal blocks the entire workbench. The first version of the Show Diff loop
            re-showed a MODAL prompt straight after opening the diff, which meant the user could not
            read the diff without dismissing the dialog -- and dismissing cancels the run. The
            feature was unusable in a single pass, and the test above did not catch it because the
            mock answered 'Generate' on the second call regardless of how it was asked.
        */
        test('given a diff was opened, the follow up prompt is not modal so the diff stays readable', async () => {

            stubCollectionResult([specDetail]);
            stubExistingGeneratedFilesWithContent('// A HAND EDITED SPEC THAT REGENERATION WOULD REPLACE');

            (vscode.window.showWarningMessage as jest.Mock)
                .mockResolvedValueOnce('Show Diff')
                .mockResolvedValueOnce('Generate');
            (vscode.window.showQuickPick as jest.Mock).mockImplementation(async (quickPickItems: any[]) => quickPickItems[0]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const promptCalls = (vscode.window.showWarningMessage as jest.Mock).mock.calls;

            // THE FIRST ASK IS A DESTRUCTIVE ACTION CONFIRMATION, WHICH SHOULD STILL INTERRUPT
            expect(promptCalls[0][1]).toEqual({ modal: true });

            /*
                The second carries its actions as plain arguments with no options object, which is
                a notification rather than a modal -- the editor behind it stays interactive.
            */
            expect(promptCalls[1].slice(1)).toEqual(['Generate', 'Show Another Diff']);
            expect(promptCalls[1].some((promptArgument: any) => promptArgument && promptArgument.modal)).toBe(false);

        });

        test('given only one file would be replaced, does not offer a second diff of the same file', async () => {

            stubCollectionResult([specDetail]);

            // ONLY THE AGGREGATOR DIFFERS, SO THERE IS EXACTLY ONE DIFFABLE FILE
            const aggregatorClassFileName = path.basename(specsClassFilePath);
            jest.spyOn(fs, 'existsSync').mockImplementation((checkedPath: any) => !String(checkedPath).includes('globalValueSets'));
            jest.spyOn(fs, 'readdirSync').mockReturnValue([] as any);
            jest.spyOn(PicklistDependencyTestService, 'buildPlannedSpecsFile').mockImplementation(
                (filePath: string, proposedContent: string, objectApiName?: string) => ({
                    filePath,
                    proposedContent,
                    objectApiName,
                    changeType: path.basename(filePath) === aggregatorClassFileName ? 'changed' as const : 'unchanged' as const
                })
            );

            (vscode.window.showWarningMessage as jest.Mock)
                .mockResolvedValueOnce('Show Diff')
                .mockResolvedValueOnce('Generate');

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const promptCalls = (vscode.window.showWarningMessage as jest.Mock).mock.calls;

            // THERE IS NOTHING ELSE TO COMPARE, SO THE SECOND ASK IS DECIDE ONLY
            expect(promptCalls[1].slice(1)).toEqual(['Generate']);

        });

        test('given only the meta xml would change, still reports what is being overwritten', async () => {

            stubCollectionResult([specDetail]);

            // AN sourceApiVersion BUMP CHANGES THE meta xml AND NOTHING ELSE
            jest.spyOn(fs, 'existsSync').mockImplementation((checkedPath: any) => !String(checkedPath).includes('globalValueSets'));
            jest.spyOn(fs, 'readdirSync').mockReturnValue([] as any);
            jest.spyOn(PicklistDependencyTestService, 'buildPlannedSpecsFile').mockImplementation(
                (filePath: string, proposedContent: string, objectApiName?: string) => ({
                    filePath,
                    proposedContent,
                    objectApiName,
                    changeType: filePath.endsWith('-meta.xml') ? 'changed' as const : 'unchanged' as const
                })
            );
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const promptMessage = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0][0];

            /*
                Both report lists filter the meta xml out, so a meta-only change used to produce an
                empty report -- a confirmation dialog with a blank body asking the user to approve
                something it declined to name.
            */
            expect(promptMessage).toContain('-meta.xml');
            expect(promptMessage).not.toContain('will:\n\n\n');

        });

        test('given a stale per-object class, names it in the report before deleting it', async () => {

            stubCollectionResult([specDetail]);
            stubExistingGeneratedFilesWithContent('// A HAND EDITED SPEC THAT REGENERATION WOULD REPLACE');
            jest.spyOn(PicklistDependencyTestService, 'findStalePerObjectSpecsClassFilePaths')
                .mockReturnValue([`${classesDirectoryPath}/SDTPLDRetiredObjectSpecs.cls`]);
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const promptMessage = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0][0];

            expect(promptMessage).toContain('SDTPLDRetiredObjectSpecs.cls');
            expect(promptMessage).toContain('Deleted');
            expect(writeSpecsClassFilesSpy).not.toHaveBeenCalled();

        });

        /*
            A missing framework class means the generated Apex will not compile at all. That is not
            part of the run report, and appending it to a success message as an information toast
            VS Code truncates would bury a blocker under two sentences of good news.
        */
        test('given framework classes that could not be supplied, keeps its own warning rather than burying it in the summary', async () => {

            stubCollectionResult([specDetail]);
            jest.spyOn(PicklistDependencyTestService, 'scaffoldMissingFrameworkClasses')
                .mockReturnValue(buildFrameworkScaffoldResult({ unavailableClassNames: ['SDTPicklistDependencySpec', 'SDTPicklistDependencyValidator'] }));

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const warningMessages = (VSCodeWorkspaceService.showWarningMessage as jest.Mock).mock.calls.map(call => String(call[0]));
            const unavailableWarning = warningMessages.find(warningMessage => warningMessage.includes('will not compile'));

            expect(unavailableWarning).toBeDefined();
            expect(unavailableWarning).toContain('SDTPicklistDependencySpec');

        });

        test('given scaffolded framework classes, names them in the run report', async () => {

            stubCollectionResult([specDetail]);
            jest.spyOn(PicklistDependencyTestService, 'scaffoldMissingFrameworkClasses')
                .mockReturnValue(buildFrameworkScaffoldResult({ scaffoldedClassNames: ['PicklistDependencySpec'] }));

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(getWrittenGenerationSummaryMarkdown()).toContain('Scaffolded the required framework class(es)');

        });

        /*
            Refreshing a stale framework class is the only thing generation does that REPLACES a
            file the user already had. Folding it into the success toast is how someone finds out
            from their git diff instead of from us.
        */
        test('given refreshed framework classes, warns about them rather than only reporting them in the summary', async () => {

            stubCollectionResult([specDetail]);
            jest.spyOn(PicklistDependencyTestService, 'scaffoldMissingFrameworkClasses')
                .mockReturnValue(buildFrameworkScaffoldResult({ refreshedClassFilePaths: ['/workspace/force-app/main/default/classes/SDTPicklistDependencyFramework/SDTPicklistDependencySpec.cls'] }));

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const warningMessages = (VSCodeWorkspaceService.showWarningMessage as jest.Mock).mock.calls.map(call => String(call[0]));
            const refreshWarning = warningMessages.find(warningMessage => warningMessage.includes('have been overwritten'));

            expect(refreshWarning).toBeDefined();
            expect(refreshWarning).toContain('SDTPicklistDependencySpec');
            // THE USER HAS TO BE TOLD LOCAL EDITS WENT, NOT JUST THAT SOMETHING CHANGED
            expect(refreshWarning).toContain('local edits');

            expect(getWrittenGenerationSummaryMarkdown()).toContain('Overwrote');

        });

        /*
            Three reasons a class can be left behind the version the specs call, one warning. Three
            toasts would describe one run three times, and VS Code stacks them.
        */
        test('given classes it could not bring up to date, warns once naming each reason', async () => {

            stubCollectionResult([specDetail]);
            jest.spyOn(PicklistDependencyTestService, 'scaffoldMissingFrameworkClasses')
                .mockReturnValue(buildFrameworkScaffoldResult({
                    symlinkedClassNames: ['SDTPicklistDependencySpec'],
                    duplicatedClassNames: ['SDTPicklistDependencyReport'],
                    refreshFailedClassNames: ['SDTPicklistDependencyValidator']
                }));

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const warningMessages = (VSCodeWorkspaceService.showWarningMessage as jest.Mock).mock.calls.map(call => String(call[0]));
            const notUpdatedWarnings = warningMessages.filter(warningMessage => warningMessage.includes('NOT at the version'));

            expect(notUpdatedWarnings).toHaveLength(1);
            expect(notUpdatedWarnings[0]).toContain('SDTPicklistDependencySpec');
            expect(notUpdatedWarnings[0]).toContain('SDTPicklistDependencyReport');
            expect(notUpdatedWarnings[0]).toContain('SDTPicklistDependencyValidator');
            expect(notUpdatedWarnings[0]).toContain('Duplicate ApexClass');

            expect(getWrittenGenerationSummaryMarkdown()).toContain('Could not bring 3 framework class(es) up to date');

        });

        test('given nothing left behind, raises no not-updated warning', async () => {

            stubCollectionResult([specDetail]);
            jest.spyOn(PicklistDependencyTestService, 'scaffoldMissingFrameworkClasses')
                .mockReturnValue(buildFrameworkScaffoldResult({ scaffoldedClassNames: ['SDTPicklistDependencySpec'] }));

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const warningMessages = (VSCodeWorkspaceService.showWarningMessage as jest.Mock).mock.calls.map(call => String(call[0]));

            expect(warningMessages.some(warningMessage => warningMessage.includes('NOT at the version'))).toBe(false);

        });

        // THE WARNING'S JOB IS "GO LOOK AT THESE IN YOUR DIFF", SO IT NAMES WHERE THEY ACTUALLY ARE
        test('the overwrite warning names the file paths, not just the class names', async () => {

            const legacyRootPath = '/workspace/force-app/main/default/classes/SDTPicklistDependencySpec.cls';

            stubCollectionResult([specDetail]);
            jest.spyOn(PicklistDependencyTestService, 'scaffoldMissingFrameworkClasses')
                .mockReturnValue(buildFrameworkScaffoldResult({ refreshedClassFilePaths: [legacyRootPath] }));

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const warningMessages = (VSCodeWorkspaceService.showWarningMessage as jest.Mock).mock.calls.map(call => String(call[0]));
            const refreshWarning = warningMessages.find(warningMessage => warningMessage.includes('have been overwritten'));

            expect(refreshWarning).toContain(legacyRootPath);

        });

        test('given no refreshed framework classes, raises no overwrite warning', async () => {

            stubCollectionResult([specDetail]);
            jest.spyOn(PicklistDependencyTestService, 'scaffoldMissingFrameworkClasses')
                .mockReturnValue(buildFrameworkScaffoldResult({}));

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const warningMessages = (VSCodeWorkspaceService.showWarningMessage as jest.Mock).mock.calls.map(call => String(call[0]));

            expect(warningMessages.some(warningMessage => warningMessage.includes('have been overwritten'))).toBe(false);

        });

        /*
            A managed package declaring dependent picklists without valueSettings can produce many
            skips. They used to arrive as up to four toasts DURING the walk, before the user knew
            whether generation had succeeded; they are now one grouped line on the finished run.
        */
        test('given many skipped fields, reports them once at the end grouped by reason rather than as toasts during the run', async () => {

            const skippedFields: IPicklistDependencySkippedField[] = [
                ...Array.from({ length: 7 }, (unusedValue, index): IPicklistDependencySkippedField => ({
                    objectApiName: 'Dependency_Example__c',
                    fieldApiName: `NoSettings_${index}__c`,
                    warning: `skipped field ${index}`,
                    reason: 'noValueSettings'
                })),
                {
                    objectApiName: 'Dependency_Example__c',
                    fieldApiName: 'BadName__c',
                    warning: 'invalid api name',
                    reason: 'invalidApiName'
                }
            ];

            stubCollectionResult([specDetail], skippedFields.map(skippedField => skippedField.warning), [], skippedFields);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            // NOT ONE TOAST PER WARNING -- THE WHOLE POINT OF THE ROLL UP
            expect(VSCodeWorkspaceService.showWarningMessage as jest.Mock).not.toHaveBeenCalled();

            const informationMessage = (vscode.window.showInformationMessage as jest.Mock).mock.calls[0][0];

            expect(informationMessage).toContain('8 field(s) skipped');
            expect(informationMessage).toContain('7 no "valueSettings" markup');
            expect(informationMessage).toContain('1 invalid api name');

        });

        /*
            The distinction the aggregate warning this replaces took care to make in prose, now made
            structurally: neither of these cost the field its spec, so neither may be counted as a
            skipped field.
        */
        test('given a dropped global value set value and a record type that assigns none, counts each apart from skipped fields', async () => {

            const skippedFields: IPicklistDependencySkippedField[] = [
                {
                    objectApiName: 'Dependency_Example__c',
                    fieldApiName: 'Neighborhood__c',
                    warning: 'values the global value set does not declare',
                    reason: 'valueNotDeclaredInGlobalValueSet'
                },
                {
                    objectApiName: 'Dependency_Example__c',
                    fieldApiName: 'Neighborhood__c',
                    recordTypeDeveloperName: 'Retail',
                    warning: 'record type assigns no values',
                    reason: 'recordTypeAssignsNoValues'
                }
            ];

            stubCollectionResult([specDetail], skippedFields.map(skippedField => skippedField.warning), [], skippedFields);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const informationMessage = (vscode.window.showInformationMessage as jest.Mock).mock.calls[0][0];

            expect(informationMessage).toContain('1 field(s) had values dropped from a spec that was still generated');
            expect(informationMessage).toContain('1 record-type-scoped combination(s) skipped');
            expect(informationMessage).not.toContain('field(s) skipped (');

        });

        test('given skipped fields, offers View Details and writes every warning to the report channel', async () => {

            const skippedFields: IPicklistDependencySkippedField[] = [{
                objectApiName: 'Dependency_Example__c',
                fieldApiName: 'NoSettings__c',
                warning: 'no valueSettings markup on NoSettings__c',
                reason: 'noValueSettings'
            }];

            stubCollectionResult([specDetail], ['no valueSettings markup on NoSettings__c'], [], skippedFields);
            jest.spyOn(VSCodeWorkspaceService, 'showPicklistDependencyCheckReport').mockImplementation(() => undefined);
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValueOnce(VIEW_GENERATION_WARNING_DETAILS_ACTION_LABEL);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect((vscode.window.showInformationMessage as jest.Mock).mock.calls[0]).toContain(VIEW_GENERATION_WARNING_DETAILS_ACTION_LABEL);

            const reportedWarnings = (VSCodeWorkspaceService.showPicklistDependencyCheckReport as jest.Mock).mock.calls[0][0];
            expect(reportedWarnings).toContain('no valueSettings markup on NoSettings__c');

            /*
                Reading the warnings must not cost the deploy offer -- it is put again once the
                report is open, so "View Details" is not a choice between understanding the run and
                finishing it.
            */
            const secondMessage = (vscode.window.showInformationMessage as jest.Mock).mock.calls[1][0];
            expect(secondMessage).toContain('Deploy the generated picklist dependency specs');

        });

        test('given no skipped fields, offers no View Details action', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect((vscode.window.showInformationMessage as jest.Mock).mock.calls[0])
                .not.toContain(VIEW_GENERATION_WARNING_DETAILS_ACTION_LABEL);

        });

        /*
            Notification, NOT the status bar. ProgressLocation.Window "supports neither cancellation
            nor discrete progress" per vscode.d.ts -- it renders no cancel button, so cancelling the
            walk would be unreachable behind it however well the token were plumbed.
        */
        test('runs behind a cancellable notification progress, the only location that can offer cancel', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const generationProgressCalls = (vscode.window.withProgress as jest.Mock).mock.calls
                .filter(progressCall => progressCall[0].title === 'Generate Picklist Dependency Tests');

            expect(generationProgressCalls.length).toBeGreaterThan(0);
            generationProgressCalls.forEach(progressCall => {
                expect(progressCall[0].location).toBe(vscode.ProgressLocation.Notification);
                expect(progressCall[0].cancellable).toBe(true);
            });

        });

        /*
            Read, ASK, write -- in three parts, so the confirmation is not competing with a spinner
            over whether the write it is asking about should happen.
        */
        test('puts the change plan confirmation between the read and the write, not inside either', async () => {

            stubCollectionResult([specDetail]);

            let callSequence: string[] = [];

            (vscode.window.withProgress as jest.Mock).mockImplementation(async (progressOptions, task) => {
                if ( progressOptions.title === 'Generate Picklist Dependency Tests' ) {
                    callSequence.push('progressScope');
                }
                return await task(
                    { report: jest.fn() },
                    { isCancellationRequested: false, onCancellationRequested: jest.fn() }
                );
            });

            jest.spyOn(PicklistDependencyTestService, 'planReplacesExistingContent').mockReturnValue(true);
            (vscode.window.showWarningMessage as jest.Mock).mockImplementation(async () => {
                callSequence.push('confirmation');
                return 'Generate';
            });

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(callSequence).toEqual(['progressScope', 'confirmation', 'progressScope']);

        });

        test('given the walk cancelled, writes nothing and says nothing was changed', async () => {

            jest.spyOn(PicklistDependencyTestService, 'collectSpecDetailsByObjectsDirectory').mockResolvedValue({
                specDetails: [],
                recordTypeSpecDetails: [],
                skippedFieldWarnings: [],
                skippedFields: [],
                cancelled: true
            });

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeSpecsClassFilesSpy).not.toHaveBeenCalled();

            const informationMessage = (vscode.window.showInformationMessage as jest.Mock).mock.calls[0][0];
            expect(informationMessage).toContain('cancelled');
            expect(informationMessage).toContain('No files were changed');

            /*
                A cancelled walk is PARTIAL by construction, so it must never fall through to the
                empty-project message -- that would report an empty project to someone who simply
                stopped the run.
            */
            expect(informationMessage).not.toContain('No dependent picklists were found');

        });

        /*
            The write is not cancellable, so there is no partial-write state to reconcile: the
            manifest is always written from the same run that emitted the classes beside it. This is
            the invariant that replaced a per-file cancel check the runtime could never have honoured.
        */
        test('writes the manifest from the same run that wrote the classes, with no cancellable window between them', async () => {

            stubCollectionResult([specDetail]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeSpecsClassFilesSpy).toHaveBeenCalled();
            expect(writeManifestSpy).toHaveBeenCalled();

            // THE WRITE PHASE TAKES THE PORT FOR PROGRESS ONLY -- NOTHING BETWEEN THE TWO CAN STOP IT
            const writeSpecsCallOrder = writeSpecsClassFilesSpy.mock.invocationCallOrder[0];
            const writeManifestCallOrder = writeManifestSpy.mock.invocationCallOrder[0];
            expect(writeManifestCallOrder).toBeGreaterThan(writeSpecsCallOrder);

        });

        /*
            The one path where the skips are most worth having: the user is deciding whether this
            generation is worth taking. Before the roll-up these fired ahead of the prompt and so
            were seen -- reporting them here is what keeps that.
        */
        test('given the change plan declined, still reports what was skipped', async () => {

            const skippedFields: IPicklistDependencySkippedField[] = [{
                objectApiName: 'Dependency_Example__c',
                fieldApiName: 'NoSettings__c',
                warning: 'no valueSettings markup',
                reason: 'noValueSettings'
            }];

            stubCollectionResult([specDetail], ['no valueSettings markup'], [], skippedFields);
            jest.spyOn(PicklistDependencyTestService, 'planReplacesExistingContent').mockReturnValue(true);
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeSpecsClassFilesSpy).not.toHaveBeenCalled();

            const warningMessages = (vscode.window.showWarningMessage as jest.Mock).mock.calls.map(warningCall => String(warningCall[0]));
            const declinedSummary = warningMessages.find(warningMessage => warningMessage.includes('were not regenerated'));

            expect(declinedSummary).toContain('1 field(s) skipped');

        });

        test('given no dependent picklists but fields that were skipped, folds the skips into the one message', async () => {

            const skippedFields: IPicklistDependencySkippedField[] = [{
                objectApiName: 'Dependency_Example__c',
                fieldApiName: 'NoSettings__c',
                warning: 'no valueSettings markup',
                reason: 'noValueSettings'
            }];

            stubCollectionResult([], ['no valueSettings markup'], [], skippedFields);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const warningMessage = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0][0];

            expect(warningMessage).toContain('No dependent picklists were found');
            expect(warningMessage).toContain('1 field(s) skipped');

        });

        test('given no dependent picklists and nothing skipped, reports only that none were found', async () => {

            stubCollectionResult([]);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            const informationMessage = (vscode.window.showInformationMessage as jest.Mock).mock.calls[0][0];

            expect(informationMessage).toContain('No dependent picklists were found');
            expect(writeSpecsClassFilesSpy).not.toHaveBeenCalled();

        });

        /*
            The progress wrapper must not swallow a throw -- an unwritable classes directory has to
            reach the same error handler it did before generation reported progress at all.
        */
        test('given a throw inside the progress scope, still routes it through ErrorHandlingService', async () => {

            jest.spyOn(PicklistDependencyTestService, 'collectSpecDetailsByObjectsDirectory')
                .mockRejectedValue(new Error('objects directory could not be read'));

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(handleCapturedErrorSpy).toHaveBeenCalledWith(expect.any(Error), 'generatePicklistDependencyTests');

        });

        test('given no workspace, reports the error rather than throwing out of the command', async () => {

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(undefined);

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(handleCapturedErrorSpy).toHaveBeenCalled();
            expect(writeSpecsClassFilesSpy).not.toHaveBeenCalled();

        });

        test('given package directory resolution failure, routes the actionable error and writes nothing', async () => {

            stubCollectionResult([specDetail]);
            jest.spyOn(PicklistDependencyTestService, 'resolveDefaultPackageDirectoryPath').mockImplementation(() => {
                throw new Error('No "sfdx-project.json" found at "/workspace/sfdx-project.json".');
            });

            await extensionCommandService.generatePicklistDependencyTests(extensionPath);

            expect(writeSpecsClassFilesSpy).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy.mock.calls[0][0].message).toContain('sfdx-project.json');

        });

    });

    /*
        generateRecipeFromConfigurationDetail had NO coverage at all, which is why a call that never
        loaded the global value sets survived here after the same bug was found and fixed on three
        other call sites. Both tests below assert what the command ACHIEVES rather than which
        arguments it passed on, because an argument-tuple assertion is exactly what failed to catch
        this elsewhere.
    */
    describe('generateRecipeFromConfigurationDetail', () => {

        const workspaceRoot = '/workspace';

        const territoryGlobalValueSetXml = `<?xml version="1.0" encoding="UTF-8"?>
<GlobalValueSet xmlns="http://soap.sforce.com/2006/04/metadata">
    <customValue>
        <fullName>Territory_North</fullName>
        <label>Territory North</label>
    </customValue>
    <masterLabel>SDT Territory Values</masterLabel>
</GlobalValueSet>`;

        let extensionCommandService: ExtensionCommandService;

        beforeEach(() => {

            jest.clearAllMocks();

            /*
                The singleton is module level and survives every test in this file. Without this reset
                these tests pass on state a SIBLING test left behind: the ordering assertion below was
                satisfied by a leftover map even with the await removed, which made it incapable of
                failing on the defect it exists to catch.
            */
            (GlobalValueSetSingleton.getInstance() as any).globalValueSets = undefined;

            extensionCommandService = new ExtensionCommandService();

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(workspaceRoot);
            jest.spyOn(ConfigurationService, 'getObjectsPathFromTreecipeJSONConfiguration')
                .mockReturnValue('./force-app/main/default/objects');
            // NO SAVED RECORD TYPE SELECTION (#196): THE CONFIG ITSELF IS NOT READ BY THESE TESTS
            jest.spyOn(RecordTypeSelectionConfiguration, 'readSavedRecordTypeSelection').mockReturnValue(undefined);
            jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

            /*
                The DirectoryProcessor CONSTRUCTOR resolves the configured faker service and throws
                when there is no configuration, which would abort the command immediately after the
                global value sets load -- silently, since the command catches. Stubbed so the run
                actually reaches the walk these tests are about.
            */
            jest.spyOn(RecipeFakerServiceFactory, 'getFakerImplementationByExtensionConfigSelection')
                .mockReturnValue(new FakerJSRecipeFakerService());

            jest.spyOn(DirectoryProcessor.prototype, 'createRecipeFilesInSubdirectory').mockResolvedValue({ runFolderPath: `${workspaceRoot}/treecipe/GeneratedRecipes/recipe-fakerjs-2026-10-08T12-00-00`, recipeFilePaths: [] });

            // A REAL globalValueSets DIRECTORY HOLDING ONE SET, READ THROUGH THE SAME CALL THE COMMAND MAKES
            jest.spyOn(fs, 'existsSync').mockReturnValue(true);
            // "Once" NOT "mockResolvedValue": the vscode factory's jest.fn is shared file-wide and clearAllMocks does not clear implementations
            (vscode.workspace.fs.readDirectory as jest.Mock).mockResolvedValueOnce([
                ['SDT_Territory_Values.globalValueSet-meta.xml', 1]
            ]);
            jest.spyOn(GlobalValueSetSingleton.getInstance(), 'getGlobalValueSetPicklistXMLFileContent')
                .mockResolvedValue(territoryGlobalValueSetXml);

        });

        test('given the recipe command, loads the global value sets beside the objects directory', async () => {

            const processAllObjectsSpy = jest.spyOn(DirectoryProcessor.prototype, 'processAllObjectsAndRelationships')
                .mockResolvedValue({} as any);

            await extensionCommandService.generateRecipeFromConfigurationDetail();

            const picklistValuesByGlobalValueSetName = GlobalValueSetSingleton.getInstance().getPicklistValueMaps();

            expect(picklistValuesByGlobalValueSetName).toBeTruthy();
            expect(picklistValuesByGlobalValueSetName['SDT_Territory_Values']).toEqual(['Territory_North']);

            // THE COMMAND MUST HAVE RUN TO COMPLETION -- THE COMMAND BODY CATCHES, SO AN ABORTED RUN IS OTHERWISE INVISIBLE
            expect(processAllObjectsSpy).toHaveBeenCalled();

        });

        /*
            The missing await is a SEPARATE defect from the flag, and correcting the flag alone would
            leave it: the walk could still start before the sets finished loading. Asserting the final
            state cannot see that race, so this captures what the singleton held at the moment the walk
            began -- the only point where the ordering is observable.
        */
        test('given the recipe command, finishes loading the sets before the objects walk begins', async () => {

            /*
                A set name of its OWN, distinct from the sibling test's. Sharing one meant a leftover
                map satisfied this assertion whether or not the load had finished, so it could not
                fail on a missing await.
            */
            (vscode.workspace.fs.readDirectory as jest.Mock).mockReset();
            (vscode.workspace.fs.readDirectory as jest.Mock).mockResolvedValueOnce([
                ['SDT_Region_Values.globalValueSet-meta.xml', 1]
            ]);
            jest.spyOn(GlobalValueSetSingleton.getInstance(), 'getGlobalValueSetPicklistXMLFileContent')
                .mockResolvedValue(`<?xml version="1.0" encoding="UTF-8"?>
<GlobalValueSet xmlns="http://soap.sforce.com/2006/04/metadata">
    <customValue>
        <fullName>Region_West</fullName>
        <label>Region West</label>
    </customValue>
    <masterLabel>SDT Region Values</masterLabel>
</GlobalValueSet>`);

            let globalValueSetsAtTheMomentTheWalkBegan: Record<string, string[]> | null | undefined;

            jest.spyOn(DirectoryProcessor.prototype, 'processAllObjectsAndRelationships')
                .mockImplementation(async () => {
                    globalValueSetsAtTheMomentTheWalkBegan = GlobalValueSetSingleton.getInstance().getPicklistValueMaps();
                    return {} as any;
                });

            await extensionCommandService.generateRecipeFromConfigurationDetail();

            expect(globalValueSetsAtTheMomentTheWalkBegan).toBeTruthy();
            expect(globalValueSetsAtTheMomentTheWalkBegan['SDT_Region_Values']).toEqual(['Region_West']);

        });

    });

    describe('runFakerGenerationByRecipeFile', () => {

        const runTimestamp = '2026-09-01T08-00-00';

        /*
            Each backend's processor output, shaped as that processor emits it, so the record counts
            in datasetSource.json come through the REAL transform rather than a stub of it.
        */
        const backendCases = [
            {
                fakerService: 'faker-js',
                processorPrototype: FakerJSRecipeProcessor.prototype,
                runFolderName: `recipe-fakerjs-${runTimestamp}`,
                recipeFileName: `recipe-fakerjs--Account-thru-Contact-${runTimestamp}.yml`,
                datasetFolderPrefix: 'dataset-fakerjs-',
                fakerOutput: JSON.stringify([
                    { object: 'Account', id: 1, nickname: 'Account_1', fields: { Name: 'Acme' } },
                    { object: 'Contact', id: 1, nickname: 'Contact_1', fields: { LastName: 'One' } },
                    { object: 'Contact', id: 2, nickname: 'Contact_2', fields: { LastName: 'Two' } }
                ])
            },
            {
                fakerService: 'snowfakery',
                processorPrototype: SnowfakeryRecipeProcessor.prototype,
                runFolderName: `recipe-${runTimestamp}`,
                recipeFileName: `recipe--Account-thru-Contact-${runTimestamp}.yml`,
                datasetFolderPrefix: 'dataset-',
                fakerOutput: JSON.stringify([
                    { _table: 'Account', id: 1, nickname: 'Account_1', Name: 'Acme' },
                    { _table: 'Contact', id: 1, nickname: 'Contact_1', LastName: 'One' },
                    { _table: 'Contact', id: 2, nickname: 'Contact_2', LastName: 'Two' }
                ])
            }
        ];

        let workspaceRoot: string;
        let extensionCommandService: ExtensionCommandService;

        const writeWorkspaceFile = (relativeFilePath: string, fileContent: string) => {
            const fullFilePath = path.join(workspaceRoot, relativeFilePath);
            fs.mkdirSync(path.dirname(fullFilePath), { recursive: true });
            fs.writeFileSync(fullFilePath, fileContent);
            return fullFilePath;
        };

        const defaultRecipeContent = '- object: Account\n  nickname: Account_1\n  count: 1\n  fields:\n    Name: Acme\n';

        const arrangeRun = (backendCase: typeof backendCases[number], recipeRelativeFolderPath: string, recipeFileName: string = backendCase.recipeFileName, recipeContent: string = defaultRecipeContent) => {

            jest.spyOn(ConfigurationService, 'getSelectedDataFakerServiceConfig').mockReturnValue(backendCase.fakerService);
            jest.spyOn(backendCase.processorPrototype, 'generateFakeDataBySelectedRecipeFile').mockResolvedValue(backendCase.fakerOutput);

            writeWorkspaceFile(`treecipe/GeneratedRecipes/${backendCase.runFolderName}/treecipeObjectsWrapper-${runTimestamp}.json`, '{}');
            const recipeFilePath = writeWorkspaceFile(`${recipeRelativeFolderPath}/${recipeFileName}`, recipeContent);

            jest.spyOn(VSCodeWorkspaceService, 'promptForDirectoryToGenerateQuickItemsForFileSelection')
                .mockResolvedValue({ label: recipeFileName, detail: recipeFilePath });

        };

        const readDatasetFolderNames = () => fs.readdirSync(path.join(workspaceRoot, 'treecipe', 'FakeDataSets')).sort();

        const readWrittenDatasetSource = (datasetFolderName: string) => JSON.parse(fs.readFileSync(
            path.join(workspaceRoot, 'treecipe', 'FakeDataSets', datasetFolderName, 'BaseArtifactFiles', 'datasetSource.json'),
            'utf8'
        ));

        beforeEach(() => {

            workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'run-faker-'));
            extensionCommandService = new ExtensionCommandService();

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(workspaceRoot);
            jest.spyOn(vscode.window, 'showInformationMessage').mockResolvedValue('Generate Data' as any);
            jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);
            // ITS WRITE IS ASYNCHRONOUS AND WOULD LAND AFTER THE TEMPORARY WORKSPACE IS REMOVED
            jest.spyOn(CollectionsApiService, 'createCollectionsApiFile').mockImplementation(() => undefined);

        });

        afterEach(() => {
            fs.rmSync(workspaceRoot, { recursive: true, force: true });
        });

        test.each(backendCases)('given $fakerService, writes datasetSource.json with the run, tree and record counts', async (backendCase) => {

            arrangeRun(backendCase, `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact`);

            await extensionCommandService.runFakerGenerationByRecipeFile();

            expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();

            const [datasetFolderName] = readDatasetFolderNames();
            expect(datasetFolderName.startsWith(backendCase.datasetFolderPrefix)).toBeTrue();

            const writtenDatasetSource = readWrittenDatasetSource(datasetFolderName);
            expect(writtenDatasetSource).toEqual({
                schemaVersion: 1,
                origin: 'runFaker',
                recipeRunFolderName: backendCase.runFolderName,
                recipeTreeFolderName: 'Account-thru-Contact',
                recipeFileName: backendCase.recipeFileName,
                fakerService: backendCase.fakerService,
                generatedAt: expect.any(String),
                recordCountsByObject: { Account: 1, Contact: 2 }
            });
            expect(new Date(writtenDatasetSource.generatedAt).toISOString()).toBe(writtenDatasetSource.generatedAt);

            const datasetFolderPath = path.join(workspaceRoot, 'treecipe', 'FakeDataSets', datasetFolderName);
            expect(fs.readdirSync(path.join(datasetFolderPath, 'BaseArtifactFiles')).sort()).toEqual([
                'datasetSource.json',
                `originalRecipe-${backendCase.recipeFileName}`,
                `originalTreecipeWrapper-treecipeObjectsWrapper-${runTimestamp}.json`
            ]);

            // THE READER LINKS WHAT THE WRITER WROTE
            const knownRecipeRuns = DatasetSourceService.findKnownRecipeRuns(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes'));
            expect(DatasetSourceService.readDatasetSource(datasetFolderPath, knownRecipeRuns)).toMatchObject({
                status: 'linked',
                basis: 'recorded',
                recipeRunFolderName: backendCase.runFolderName,
                recipeTreeFolderName: 'Account-thru-Contact'
            });

        });

        describe('the record types the data set carries (#621)', () => {

            const twoRecordTypeRecipeContent = [
                '- object: Account',
                '  nickname: Account_Business_NickName',
                '  count: 1',
                '  fields:',
                '    RecordTypeId: Account.Business',
                '    Name: Acme',
                '- object: Account',
                '  nickname: Account_Partner_NickName',
                '  count: 1',
                '  fields:',
                '    RecordTypeId: Account.Partner',
                '    Name: Acme',
                ''
            ].join('\n');

            const defaultRecordTypeRecipeContent = [
                '- object: Account',
                '  nickname: Account_NickName',
                '  count: 1',
                '  fields:',
                '    RecordTypeId: Account.Business',
                '                    ### TODO: -- RecordType Options -- From below, choose the expected Record Type Developer Name and ensure the rest of fields on this object recipe is consistent with the record type selection',
                '                    # Account.Partner',
                '    Name: Acme',
                ''
            ].join('\n');

            test.each(backendCases)('given $fakerService and a recipe with a block per chosen record type, records them in block order', async (backendCase) => {

                arrangeRun(backendCase, `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact`, backendCase.recipeFileName, twoRecordTypeRecipeContent);

                await extensionCommandService.runFakerGenerationByRecipeFile();

                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
                const [datasetFolderName] = readDatasetFolderNames();
                expect(readWrittenDatasetSource(datasetFolderName).recordTypesByObject).toEqual({ Account: ['Business', 'Partner'] });

            });

            test.each(backendCases)('given $fakerService and a block written as the default, records no record types', async (backendCase) => {

                arrangeRun(backendCase, `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact`, backendCase.recipeFileName, defaultRecordTypeRecipeContent);

                await extensionCommandService.runFakerGenerationByRecipeFile();

                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
                const [datasetFolderName] = readDatasetFolderNames();
                expect(readWrittenDatasetSource(datasetFolderName)).not.toHaveProperty('recordTypesByObject');

            });

            test('reads the record types from the copy the Recipe Cockpit handed it, not the recipe file', async () => {

                const [fakerJsCase] = backendCases;
                arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`, fakerJsCase.recipeFileName, defaultRecordTypeRecipeContent);
                const recipeFilePath = path.join(workspaceRoot, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`, fakerJsCase.recipeFileName);

                const datasetFolderPath = await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath, {
                    recipeText: twoRecordTypeRecipeContent,
                    excludedObjectApiNames: [],
                    objectCountsByObject: { Account: 2 }
                }, { isConfirmed: true });

                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
                expect(readWrittenDatasetSource(path.basename(datasetFolderPath as string)).recordTypesByObject).toEqual({ Account: ['Business', 'Partner'] });

            });

        });

        test.each(backendCases)('given $fakerService and a recipe directly under GeneratedRecipes, records no run or tree', async (backendCase) => {

            arrangeRun(backendCase, 'treecipe/GeneratedRecipes');

            await extensionCommandService.runFakerGenerationByRecipeFile();

            expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();

            const writtenDatasetSource = readWrittenDatasetSource(readDatasetFolderNames()[0]);
            expect(writtenDatasetSource.recipeRunFolderName).toBeNull();
            expect(writtenDatasetSource.recipeTreeFolderName).toBeNull();
            expect(writtenDatasetSource.recipeFileName).toBe(backendCase.recipeFileName);

        });

        // #185: A HAND-PLACED RECIPE'S NAME MAY CONTAIN "..", WHICH IS A PATH ONLY AS A WHOLE SEGMENT
        test.each(backendCases)('given $fakerService and my..recipe.yml directly under GeneratedRecipes, generates data and records that file name', async (backendCase) => {

            arrangeRun(backendCase, 'treecipe/GeneratedRecipes', 'my..recipe.yml');

            await extensionCommandService.runFakerGenerationByRecipeFile();

            expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
            expect(backendCase.processorPrototype.generateFakeDataBySelectedRecipeFile).toHaveBeenCalledTimes(1);

            const [datasetFolderName] = readDatasetFolderNames();
            expect(datasetFolderName.startsWith(backendCase.datasetFolderPrefix)).toBeTrue();
            expect(readWrittenDatasetSource(datasetFolderName)).toMatchObject({
                recipeRunFolderName: null,
                recipeTreeFolderName: null,
                recipeFileName: 'my..recipe.yml',
                fakerService: backendCase.fakerService,
                recordCountsByObject: { Account: 1, Contact: 2 }
            });

        });

        test.each(backendCases)('given $fakerService and a tree folder named team..v2, records it as the tree and links it', async (backendCase) => {

            arrangeRun(backendCase, `treecipe/GeneratedRecipes/${backendCase.runFolderName}/team..v2`);

            await extensionCommandService.runFakerGenerationByRecipeFile();

            expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();

            const [datasetFolderName] = readDatasetFolderNames();
            expect(readWrittenDatasetSource(datasetFolderName)).toMatchObject({
                recipeRunFolderName: backendCase.runFolderName,
                recipeTreeFolderName: 'team..v2',
                recipeFileName: backendCase.recipeFileName
            });

            const knownRecipeRuns = DatasetSourceService.findKnownRecipeRuns(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes'));
            expect(DatasetSourceService.readDatasetSource(path.join(workspaceRoot, 'treecipe', 'FakeDataSets', datasetFolderName), knownRecipeRuns)).toMatchObject({
                status: 'linked',
                recipeRunFolderName: backendCase.runFolderName,
                recipeTreeFolderName: 'team..v2'
            });

        });

        test('given two runs in the same second, the second data set gets a -2 suffix instead of throwing', async () => {

            const [fakerJsCase] = backendCases;
            arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
            jest.spyOn(VSCodeWorkspaceService, 'getNowIsoDateTimestamp').mockReturnValue('2026-09-02T10-00-00');

            await extensionCommandService.runFakerGenerationByRecipeFile();
            await extensionCommandService.runFakerGenerationByRecipeFile();
            await extensionCommandService.runFakerGenerationByRecipeFile();

            expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
            expect(readDatasetFolderNames()).toEqual([
                'dataset-fakerjs-2026-09-02T10-00-00',
                'dataset-fakerjs-2026-09-02T10-00-00-2',
                'dataset-fakerjs-2026-09-02T10-00-00-3'
            ]);

        });

        test('given a run folder with no objects wrapper, writes no datasetSource.json for the failed data set', async () => {

            const [fakerJsCase] = backendCases;
            arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
            fs.unlinkSync(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', fakerJsCase.runFolderName, `treecipeObjectsWrapper-${runTimestamp}.json`));

            await extensionCommandService.runFakerGenerationByRecipeFile();

            expect(ErrorHandlingService.handleCapturedError).toHaveBeenCalledWith(expect.any(Error), 'runFakerGenerationByRecipeFile');
            const [datasetFolderName] = readDatasetFolderNames();
            expect(fs.readdirSync(path.join(workspaceRoot, 'treecipe', 'FakeDataSets', datasetFolderName, 'BaseArtifactFiles')))
                .not.toContain('datasetSource.json');

        });

        /*
            #219: a Recipe Cockpit tree with excluded objects hands Run Faker a filtered copy. The copy
            is what the processor runs and what the data set keeps beside the original recipe; the
            recipe file is never written, and datasetSource.json names what was left out.
        */
        describe('given a filtered copy from the Recipe Cockpit (#219)', () => {

            const filteredRecipeText = '# Recipe Cockpit -- a filtered copy of this tree\'s recipe, leaving out: Contact\n- object: Account\n  nickname: Account_1\n  count: 1\n  fields:\n    Name: Acme\n';

            test.each(backendCases)('given $fakerService, generates from the copy, keeps it beside the original and records the excluded objects', async (backendCase) => {

                arrangeRun(backendCase, `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact`);
                const recipeFilePath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', backendCase.runFolderName, 'Account-thru-Contact', backendCase.recipeFileName);
                const recipeContent = fs.readFileSync(recipeFilePath, 'utf8');
                let generatedFromText: string | undefined;
                let generatedFromPath: string | undefined;
                ( backendCase.processorPrototype.generateFakeDataBySelectedRecipeFile as jest.Mock ).mockImplementation(async (generationRecipeFilePath: string) => {
                    generatedFromPath = generationRecipeFilePath;
                    generatedFromText = fs.readFileSync(generationRecipeFilePath, 'utf8');
                    return backendCase.fakerOutput;
                });

                const copyFileSpy = jest.spyOn(fs, 'copyFileSync');

                await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath, { recipeText: filteredRecipeText, excludedObjectApiNames: ['Contact'] });

                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
                expect(generatedFromText).toBe(filteredRecipeText);
                expect(path.basename(generatedFromPath as string)).toBe(`filteredRecipe-${backendCase.recipeFileName}`);
                // #623: THE COPY THE DATA SET KEEPS IS WRITTEN EXCLUSIVELY, NEVER OVER A FILE ALREADY THERE
                expect(copyFileSpy.mock.calls.filter(([, copyPath]) => path.basename(String(copyPath)).startsWith('filteredRecipe-')).map(([, , copyMode]) => copyMode)).toEqual([fs.constants.COPYFILE_EXCL]);
                // THE TEMPORARY COPY IS GONE, AND IT WAS NEVER IN THE WORKSPACE
                expect(fs.existsSync(generatedFromPath as string)).toBeFalse();
                expect(( generatedFromPath as string ).startsWith(workspaceRoot)).toBeFalse();
                expect(fs.readFileSync(recipeFilePath, 'utf8')).toBe(recipeContent);

                const [datasetFolderName] = readDatasetFolderNames();
                const baseArtifactsPath = path.join(workspaceRoot, 'treecipe', 'FakeDataSets', datasetFolderName, 'BaseArtifactFiles');
                expect(fs.readFileSync(path.join(baseArtifactsPath, `originalRecipe-${backendCase.recipeFileName}`), 'utf8')).toBe(recipeContent);
                expect(fs.readFileSync(path.join(baseArtifactsPath, `filteredRecipe-${backendCase.recipeFileName}`), 'utf8')).toBe(filteredRecipeText);
                expect(readWrittenDatasetSource(datasetFolderName)).toMatchObject({
                    recipeTreeFolderName: 'Account-thru-Contact',
                    recipeFileName: backendCase.recipeFileName,
                    excludedObjectApiNames: ['Contact']
                });

            });

            test.each(backendCases)('given $fakerService and only unticked fields (#220), generates from the copy and records the fields by object', async (backendCase) => {

                arrangeRun(backendCase, `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact`);
                const recipeFilePath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', backendCase.runFolderName, 'Account-thru-Contact', backendCase.recipeFileName);
                let generatedFromText: string | undefined;
                ( backendCase.processorPrototype.generateFakeDataBySelectedRecipeFile as jest.Mock ).mockImplementation(async (generationRecipeFilePath: string) => {
                    generatedFromText = fs.readFileSync(generationRecipeFilePath, 'utf8');
                    return backendCase.fakerOutput;
                });

                await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath, {
                    recipeText: filteredRecipeText,
                    excludedObjectApiNames: [],
                    excludedFieldApiNamesByObject: { Account: ['Phone', 'Site'] }
                });

                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
                expect(generatedFromText).toBe(filteredRecipeText);
                const [datasetFolderName] = readDatasetFolderNames();
                const writtenSource = readWrittenDatasetSource(datasetFolderName);
                expect(writtenSource).toMatchObject({ excludedFieldApiNamesByObject: { Account: ['Phone', 'Site'] } });
                expect(writtenSource).not.toHaveProperty('excludedObjectApiNames');

            });

            test('the modal summarizes the copy, not the recipe', async () => {

                const [fakerJsCase] = backendCases;
                arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
                const recipeFilePath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', fakerJsCase.runFolderName, 'Account-thru-Contact', fakerJsCase.recipeFileName);
                fs.writeFileSync(recipeFilePath, '- object: Account\n  nickname: Account_1\n  count: 1\n  fields:\n    Name: Acme\n- object: Contact\n  nickname: Contact_1\n  count: 1\n  fields:\n    LastName: One\n');
                const summarySpy = jest.spyOn(FakerJSRecipeProcessor, 'buildRecipeDataStructureSummary');

                await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath, { recipeText: filteredRecipeText, excludedObjectApiNames: ['Contact'] });

                expect(summarySpy).toHaveBeenCalledTimes(1);
                expect(( summarySpy.mock.calls[0][0] as Array<{ object: string }> ).map(entry => entry.object)).toEqual(['Account']);

            });

            test.each([
                ['no recipe path', undefined, { recipeText: filteredRecipeText, excludedObjectApiNames: ['Contact'] }],
                ['a copy with no text', 'PATH', { excludedObjectApiNames: ['Contact'] }],
                ['a copy naming no excluded object', 'PATH', { recipeText: filteredRecipeText, excludedObjectApiNames: [] }],
                ['a copy naming no excluded object and an empty field map', 'PATH', { recipeText: filteredRecipeText, excludedObjectApiNames: [], excludedFieldApiNamesByObject: { Account: [] } }],
                ['a copy with no excluded-object list', 'PATH', { recipeText: filteredRecipeText, excludedFieldApiNamesByObject: { Account: ['Phone'] } }],
                ['a field map that is an array', 'PATH', { recipeText: filteredRecipeText, excludedObjectApiNames: [], excludedFieldApiNamesByObject: [['Account', ['Phone']]] }],
                ['a field map naming an object that is not an api name', 'PATH', { recipeText: filteredRecipeText, excludedObjectApiNames: [], excludedFieldApiNamesByObject: { 'Account\n# x': ['Phone'] } }],
                ['a field map naming a field that is not an api name', 'PATH', { recipeText: filteredRecipeText, excludedObjectApiNames: [], excludedFieldApiNamesByObject: { Account: ['Phone\n# x'] } }],
                ['a copy naming an object that is not a string', 'PATH', { recipeText: filteredRecipeText, excludedObjectApiNames: [7] }],
                ['a copy naming an object that is not an api name', 'PATH', { recipeText: filteredRecipeText, excludedObjectApiNames: ['Contact\n# x'] }],
                ['a copy that is an array', 'PATH', [filteredRecipeText]]
            ])('refuses %s before generating anything', async (_description, recipePathMarker, filteredRecipe) => {

                const [fakerJsCase] = backendCases;
                arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
                const recipeFilePath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', fakerJsCase.runFolderName, 'Account-thru-Contact', fakerJsCase.recipeFileName);
                const showWarningMessageSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);

                await extensionCommandService.runFakerGenerationByRecipeFile(recipePathMarker === undefined ? undefined : recipeFilePath, filteredRecipe as any);

                expect(showWarningMessageSpy).toHaveBeenCalledWith('Run Faker was handed a filtered recipe it could not use, so nothing was generated.');
                expect(fakerJsCase.processorPrototype.generateFakeDataBySelectedRecipeFile).not.toHaveBeenCalled();
                expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', 'FakeDataSets'))).toBeFalse();

            });

            test('removes the temporary copy when generation fails', async () => {

                const [fakerJsCase] = backendCases;
                arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
                const recipeFilePath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', fakerJsCase.runFolderName, 'Account-thru-Contact', fakerJsCase.recipeFileName);
                let generatedFromPath: string | undefined;
                ( fakerJsCase.processorPrototype.generateFakeDataBySelectedRecipeFile as jest.Mock ).mockImplementation(async (generationRecipeFilePath: string) => {
                    generatedFromPath = generationRecipeFilePath;
                    throw new Error('faker failed');
                });

                await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath, { recipeText: filteredRecipeText, excludedObjectApiNames: ['Contact'] });

                expect(ErrorHandlingService.handleCapturedError).toHaveBeenCalledWith(expect.objectContaining({ message: 'faker failed' }), 'runFakerGenerationByRecipeFile');
                expect(fs.existsSync(path.dirname(generatedFromPath as string))).toBeFalse();

            });

        });

        /*
            #255: Run Faker resolves to the data set folder it wrote, so the Recipe Cockpit's tree
            insert inserts exactly what was generated; the insert's own host modal already asked, so
            { isConfirmed: true } with a recipe path skips the "Generate Data" question; and a filtered
            copy may carry only record counts.
        */
        describe('the Recipe Cockpit tree insert (#255)', () => {

            const countedRecipeText = '# Recipe Cockpit -- a filtered copy of this tree\'s recipe, with counts: Account 3\n- object: Account\n  nickname: Account_1\n  count: 3\n  fields:\n    Name: Acme\n';
            const fakeDataSetsPath = () => path.join(workspaceRoot, 'treecipe', 'FakeDataSets');
            const recipeFilePathOf = (backendCase: typeof backendCases[number]) => path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', backendCase.runFolderName, 'Account-thru-Contact', backendCase.recipeFileName);

            beforeEach(() => {
                jest.spyOn(ConfigurationService, 'getGeneratedRecipesFolderPath').mockReturnValue('treecipe/GeneratedRecipes');
                jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
                // A jest.fn FROM THE vscode MOCK FACTORY, WHICH KEEPS EVERY EARLIER TEST'S CALLS
                (vscode.window.showInformationMessage as jest.Mock).mockClear();
            });

            test.each(backendCases)('given $fakerService, resolves to the data set folder it wrote', async (backendCase) => {

                arrangeRun(backendCase, `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact`);

                const datasetFolderPath = await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePathOf(backendCase));

                const [datasetFolderName] = readDatasetFolderNames();
                expect(typeof datasetFolderPath).toBe('string');
                expect(path.resolve(datasetFolderPath as string)).toBe(path.join(fakeDataSetsPath(), datasetFolderName));
                expect(fs.existsSync(path.join(datasetFolderPath as string, 'BaseArtifactFiles', 'datasetSource.json'))).toBeTrue();

            });

            test('resolves to the folder from the picker too', async () => {

                const [fakerJsCase] = backendCases;
                arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);

                const datasetFolderPath = await extensionCommandService.runFakerGenerationByRecipeFile();

                expect(path.resolve(datasetFolderPath as string)).toBe(path.join(fakeDataSetsPath(), readDatasetFolderNames()[0]));

            });

            test('resolves to undefined when the modal is cancelled, the path refused, the copy refused, or generation fails', async () => {

                const [fakerJsCase] = backendCases;
                arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
                const recipeFilePath = recipeFilePathOf(fakerJsCase);

                jest.spyOn(vscode.window, 'showInformationMessage').mockResolvedValueOnce(undefined);
                await expect(extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath)).resolves.toBeUndefined();

                await expect(extensionCommandService.runFakerGenerationByRecipeFile(path.join(workspaceRoot, 'elsewhere.yml'))).resolves.toBeUndefined();

                await expect(extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath, { recipeText: countedRecipeText, excludedObjectApiNames: [], objectCountsByObject: { Account: 0 } })).resolves.toBeUndefined();

                expect(fs.existsSync(fakeDataSetsPath())).toBeFalse();

                ( fakerJsCase.processorPrototype.generateFakeDataBySelectedRecipeFile as jest.Mock ).mockRejectedValueOnce(new Error('faker failed'));
                await expect(extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath, undefined, { isConfirmed: true })).resolves.toBeUndefined();
                expect(ErrorHandlingService.handleCapturedError).toHaveBeenCalledWith(expect.objectContaining({ message: 'faker failed' }), 'runFakerGenerationByRecipeFile');

            });

            test.each(backendCases)('given $fakerService and { isConfirmed: true } with a path, skips the "Generate Data" modal and generates', async (backendCase) => {

                arrangeRun(backendCase, `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact`);

                const datasetFolderPath = await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePathOf(backendCase), undefined, { isConfirmed: true });

                expect(vscode.window.showInformationMessage).not.toHaveBeenCalledWith(expect.any(String), { modal: true }, 'Generate Data');
                expect(backendCase.processorPrototype.generateFakeDataBySelectedRecipeFile).toHaveBeenCalledWith(recipeFilePathOf(backendCase));
                expect(datasetFolderPath).toBeString();

            });

            test('{ isConfirmed: true } without a path still asks, after the picker', async () => {

                const [fakerJsCase] = backendCases;
                arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
                jest.spyOn(vscode.window, 'showInformationMessage').mockResolvedValue(undefined);

                const datasetFolderPath = await extensionCommandService.runFakerGenerationByRecipeFile(undefined, undefined, { isConfirmed: true });

                expect(VSCodeWorkspaceService.promptForDirectoryToGenerateQuickItemsForFileSelection).toHaveBeenCalledTimes(1);
                expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(expect.any(String), { modal: true }, 'Generate Data');
                expect(datasetFolderPath).toBeUndefined();
                expect(fakerJsCase.processorPrototype.generateFakeDataBySelectedRecipeFile).not.toHaveBeenCalled();

            });

            test('runs a copy carrying switched-off validation rules (#325) and faker constraints (#323), and records both in datasetSource.json', async () => {

                const [fakerJsCase] = backendCases;
                arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
                const recipeFilePath = recipeFilePathOf(fakerJsCase);
                ( fakerJsCase.processorPrototype.generateFakeDataBySelectedRecipeFile as jest.Mock ).mockResolvedValue(fakerJsCase.fakerOutput);

                const datasetFolderPath = await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath, {
                    recipeText: countedRecipeText,
                    excludedObjectApiNames: [],
                    constraintsByObject: { Account: { NumberOfEmployees: { min: '10' } } },
                    validationRulesOffByObject: { Account: ['AnnualRevenue'] }
                }, { isConfirmed: true });

                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
                const writtenSource = readWrittenDatasetSource(path.basename(datasetFolderPath as string));
                expect(writtenSource.validationRulesOffByObject).toEqual({ Account: ['AnnualRevenue'] });
                expect(writtenSource.constraintsByObject).toEqual({ Account: { NumberOfEmployees: { min: '10' } } });

            });

            test('runs a copy carrying only record counts, and records them in datasetSource.json', async () => {

                const [fakerJsCase] = backendCases;
                arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
                const recipeFilePath = recipeFilePathOf(fakerJsCase);
                const recipeContent = fs.readFileSync(recipeFilePath, 'utf8');
                let generatedFromText: string | undefined;
                ( fakerJsCase.processorPrototype.generateFakeDataBySelectedRecipeFile as jest.Mock ).mockImplementation(async (generationRecipeFilePath: string) => {
                    generatedFromText = fs.readFileSync(generationRecipeFilePath, 'utf8');
                    return fakerJsCase.fakerOutput;
                });

                const datasetFolderPath = await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath, {
                    recipeText: countedRecipeText,
                    excludedObjectApiNames: [],
                    objectCountsByObject: { Account: 3 }
                }, { isConfirmed: true });

                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
                expect(generatedFromText).toBe(countedRecipeText);
                expect(fs.readFileSync(recipeFilePath, 'utf8')).toBe(recipeContent);
                const writtenSource = readWrittenDatasetSource(path.basename(datasetFolderPath as string));
                expect(writtenSource.objectCountsByObject).toEqual({ Account: 3 });
                expect(writtenSource).not.toHaveProperty('excludedObjectApiNames');
                expect(writtenSource).not.toHaveProperty('excludedFieldApiNamesByObject');
                expect(fs.readFileSync(path.join(datasetFolderPath as string, 'BaseArtifactFiles', `filteredRecipe-${fakerJsCase.recipeFileName}`), 'utf8')).toBe(countedRecipeText);

            });

            test('records no counts for a run with none', async () => {

                const [fakerJsCase] = backendCases;
                arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);

                const datasetFolderPath = await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePathOf(fakerJsCase));

                expect(readWrittenDatasetSource(path.basename(datasetFolderPath as string))).not.toHaveProperty('objectCountsByObject');

            });

            describe('readRunFakerOptions', () => {

                test('confirms only for a token the host issued, and only once', () => {
                    const confirmationToken = RunFakerConfirmation.issue();
                    expect(ExtensionCommandService.readRunFakerOptions({ confirmationToken: confirmationToken, other: 'x' })).toEqual({ isConfirmed: true });
                    expect(ExtensionCommandService.readRunFakerOptions({ confirmationToken: confirmationToken })).toEqual({});
                });

                test('confirms nothing for a revoked token, or for a flag a caller wrote into the arguments (#255 security review)', () => {
                    const confirmationToken = RunFakerConfirmation.issue();
                    RunFakerConfirmation.revoke(confirmationToken);
                    expect(ExtensionCommandService.readRunFakerOptions({ confirmationToken: confirmationToken })).toEqual({});
                    expect(ExtensionCommandService.readRunFakerOptions({ isConfirmed: true })).toEqual({});
                    expect(ExtensionCommandService.readRunFakerOptions({ confirmationToken: 'a'.repeat(64) })).toEqual({});
                });

                test.each([
                    ['undefined', undefined],
                    ['null', null],
                    ['true itself', true],
                    ['a string', 'isConfirmed'],
                    ['isConfirmed true', { isConfirmed: true }],
                    ['isConfirmed "true"', { isConfirmed: 'true' }],
                    ['isConfirmed 1', { isConfirmed: 1 }],
                    ['isConfirmed false', { isConfirmed: false }],
                    ['an empty object', {}]
                ])('reads %s as no options', (_description, candidate) => {
                    expect(ExtensionCommandService.readRunFakerOptions(candidate)).toEqual({});
                });

            });

            describe('isRunFakerFilteredRecipe', () => {

                test('accepts a copy carrying only faker constraints (#323)', () => {
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], constraintsByObject: { Account: { NumberOfEmployees: { min: '1' }, Founded__c: { min: '-30d', max: 'today' } } } })).toBeTrue();
                });

                test.each([
                    ['an empty constraint map and nothing else left out', {}],
                    ['an object with no constraints and nothing else left out', { Account: {} }],
                    ['a constraint with no bound', { Account: { NumberOfEmployees: {} } }],
                    ['a bound that is a number', { Account: { NumberOfEmployees: { min: 1 } } }],
                    ['a constraint that is a string', { Account: { NumberOfEmployees: '1' } }],
                    ['a field name that is not an api name', { Account: { 'Name\n- object: Evil': { min: '1' } } }],
                    ['an object name that is not an api name', { 'Bad Name': { Name: { min: '1' } } }],
                    ['an object entry that is null', { Account: null }],
                    ['a constraint map that is an array', [['Account', 'x']]]
                ])('refuses faker constraints with %s', (_description, constraintsByObject) => {
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], constraintsByObject })).toBeFalse();
                });

                test('accepts a copy carrying only switched-off validation rules (#325)', () => {
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], validationRulesOffByObject: { Account: ['NumberOfEmployees'] } })).toBeTrue();
                });

                test.each([
                    ['an empty map and nothing else left out', {}],
                    ['an object with no fields and nothing else left out', { Account: [] }],
                    ['a field name that is not an api name', { Account: ['Name\n- object: Evil'] }],
                    ['an object name that is not an api name', { 'Bad Name': ['Name'] }],
                    ['a field list that is a string', { Account: 'Name' }]
                ])('refuses switched-off validation rules with %s', (_description, validationRulesOffByObject) => {
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], validationRulesOffByObject })).toBeFalse();
                });

                // ONE OCCURRENCE'S OWN SETTINGS (#467): "<Object>\n<Nickname>", EACH PART AN API NAME, IN EVERY OBJECT-KEYED MAP
                test('accepts occurrence keys in the unticked fields, counts, fixed values and switched-off rules (#467)', () => {
                    const occurrenceKey = 'Account\nAccount_child_NickName';
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({
                        recipeText: countedRecipeText,
                        excludedObjectApiNames: [],
                        excludedFieldApiNamesByObject: { [occurrenceKey]: ['Name'] },
                        objectCountsByObject: { [occurrenceKey]: 3 },
                        fixedValuesByObject: { [occurrenceKey]: { Name: 'Child Co' } },
                        validationRulesOffByObject: { [occurrenceKey]: ['NumberOfEmployees'] }
                    })).toBeTrue();
                });

                test.each([
                    ['a nickname that is not an api name', 'Account\nnot a name'],
                    ['a third key part', 'Account\nA\nB'],
                    ['an empty nickname', 'Account\n'],
                    ['a line of YAML for a nickname', 'Account\n- object: Evil']
                ])('refuses an occurrence key with %s (#467)', (_description, occurrenceKey) => {
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], excludedFieldApiNamesByObject: { [occurrenceKey]: ['Name'] } })).toBeFalse();
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], objectCountsByObject: { [occurrenceKey]: 3 } })).toBeFalse();
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], fixedValuesByObject: { [occurrenceKey]: { Name: 'x' } } })).toBeFalse();
                });

                test('accepts a copy built for ticked record types with nothing else left out or set, an empty selection included (#623)', () => {
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], recordTypeSelection: { Account: ['Business', 'Partner'] } })).toBeTrue();
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], recordTypeSelection: {} })).toBeTrue();
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [] })).toBeFalse();
                });

                test.each([
                    ['a list in place of a map', ['Account']],
                    ['a string in place of a list', { Account: 'Partner' }],
                    ['a developer name that is not an api name', { Account: ['Partner\n- object: Evil'] }],
                    ['an object name that is not an api name', { 'not a name': ['Partner'] }],
                    ['an occurrence key for an object', { 'Account\nAccount_NickName': ['Partner'] }],
                    ['null', null]
                ])('refuses a record type selection that is %s, whatever else the copy carries (#623)', (_description, recordTypeSelection) => {
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: ['Contact'], recordTypeSelection: recordTypeSelection })).toBeFalse();
                });

                test('accepts a copy carrying only fixed values (#262)', () => {
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], fixedValuesByObject: { Account: { Name: 'Acme "Ltd"', Active__c: 'true' } } })).toBeTrue();
                });

                test.each([
                    ['an empty value map and nothing else left out', {}],
                    ['an object with no values and nothing else left out', { Account: {} }],
                    ['a value that is a number', { Account: { Score__c: 4 } }],
                    ['a field name that is not an api name', { Account: { 'Name\n- object: Evil': 'x' } }],
                    ['an object name that is not an api name', { 'Bad Name': { Name: 'x' } }],
                    ['an object entry that is an array', { Account: ['x'] }],
                    ['an object entry that is null', { Account: null }],
                    ['a value map that is an array', [['Account', 'x']]],
                    ['a value map that is null', null]
                ])('refuses fixed values with %s', (_description, fixedValuesByObject) => {
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], fixedValuesByObject })).toBeFalse();
                });

                test('accepts a copy carrying only record counts', () => {
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], objectCountsByObject: { Account: 3, Contact__c: Number.MAX_SAFE_INTEGER } })).toBeTrue();
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: ['Contact'], objectCountsByObject: { Account: 3 } })).toBeTrue();
                });

                test.each([
                    ['an empty count map and nothing else left out', {}],
                    ['a count of zero', { Account: 0 }],
                    ['a negative count', { Account: -1 }],
                    ['a fractional count', { Account: 2.5 }],
                    ['a string count', { Account: '3' }],
                    ['a count past MAX_SAFE_INTEGER', { Account: Number.MAX_SAFE_INTEGER + 1 }],
                    ['NaN', { Account: NaN }],
                    ['a name that is not an api name', { 'Account\n# x': 3 }],
                    ['a name with a space', { 'Bad Name': 3 }],
                    ['a count map that is an array', [['Account', 3]]],
                    ['a count map that is null', null]
                ])('refuses %s', (_description, objectCountsByObject) => {
                    expect(ExtensionCommandService.isRunFakerFilteredRecipe({ recipeText: countedRecipeText, excludedObjectApiNames: [], objectCountsByObject })).toBeFalse();
                });

            });

        });

        // #186: A js-yaml PARSE ERROR QUOTES THE RECIPE LINE IT FAILED ON, AND THAT LINE IS THE REPOSITORY AUTHOR'S
        test('given a recipe whose YAML fails to parse on a command-link line, warns with no link and no error template', async () => {

            const [fakerJsCase] = backendCases;
            arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
            const commandLinkPayload = '[x](command:git.push)';
            const hostileRecipeFilePath = writeWorkspaceFile(
                `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact/${fakerJsCase.recipeFileName}`,
                `- object: Account\n  nickname: Account_1\n${commandLinkPayload}\n`
            );
            jest.spyOn(VSCodeWorkspaceService, 'openFileInEditorAtSelection').mockResolvedValue(undefined);
            const showWarningMessageSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
            const showErrorMessageSpy = jest.spyOn(vscode.window, 'showErrorMessage').mockResolvedValue(undefined);

            await extensionCommandService.runFakerGenerationByRecipeFile(hostileRecipeFilePath);

            expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
            expect(showErrorMessageSpy).not.toHaveBeenCalled();
            expect(showWarningMessageSpy).toHaveBeenCalledTimes(1);
            const [shownText] = showWarningMessageSpy.mock.calls[0];
            expect(shownText).toContain('end of the stream or a document separator is expected');
            expect(shownText).not.toContain('](command:');
            expect(shownText).not.toMatch(/[[\]()]/);
            expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', 'FakeDataSets'))).toBeFalse();

        });

        // 18 LEVELS: OVER THE LIMIT, YET SMALL ENOUGH TO RUN IF THE CHECK IS EVER LOST, SO THESE FAIL RATHER THAN CRASH
        describe('given a recipe whose aliases stand for far more than the file (#856)', () => {

            const doublingRecipeContent = `- &level0 { object: Contact }\n${Array.from({ length: 18 }, (_, levelIndex) =>
                `- &level${levelIndex + 1} { object: Contact, friends: [*level${levelIndex}, *level${levelIndex}] }\n`).join('')}`;

            let showWarningMessageSpy: jest.SpyInstance;
            let buildSummarySpy: jest.SpyInstance;

            beforeEach(() => {
                jest.spyOn(ConfigurationService, 'getGeneratedRecipesFolderPath').mockReturnValue('treecipe/GeneratedRecipes');
                buildSummarySpy = jest.spyOn(FakerJSRecipeProcessor, 'buildRecipeDataStructureSummary');
                showWarningMessageSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
                // A jest.fn FROM THE vscode MOCK FACTORY, WHICH KEEPS EVERY EARLIER TEST'S CALLS
                (vscode.window.showInformationMessage as jest.Mock).mockClear();
            });

            const expectRefusedBeforeTheConfirmation = (backendCase: typeof backendCases[number], shownRecipeFileName: string) => {

                expect(showWarningMessageSpy.mock.calls).toEqual([[
                    `Run Faker did not run ${shownRecipeFileName}: its YAML aliases (*name) add more than 1,000,000 characters when written out in full.`
                    + ' Replace some aliases with the text they stand for, or remove them, and run again.'
                ]]);
                // THE SUMMARY IS WHAT RAN OUT OF MEMORY, SO THE CHECK COMES BEFORE IT, NOT ONLY BEFORE THE CONFIRMATION
                expect(buildSummarySpy).not.toHaveBeenCalled();
                expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
                expect(backendCase.processorPrototype.generateFakeDataBySelectedRecipeFile).not.toHaveBeenCalled();
                expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', 'FakeDataSets'))).toBeFalse();

            };

            test.each(backendCases)('refuses a $fakerService recipe before the confirmation, and writes no data set', async (backendCase) => {

                arrangeRun(backendCase, `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact`, backendCase.recipeFileName, doublingRecipeContent);

                await expect(extensionCommandService.runFakerGenerationByRecipeFile()).resolves.toBeUndefined();

                expectRefusedBeforeTheConfirmation(backendCase, backendCase.recipeFileName);

            });

            test.each(backendCases)('refuses the filtered $fakerService copy the Recipe Cockpit hands in', async (backendCase) => {

                const recipeRelativeFolderPath = `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact`;
                arrangeRun(backendCase, recipeRelativeFolderPath);

                await expect(extensionCommandService.runFakerGenerationByRecipeFile(
                    path.join(workspaceRoot, recipeRelativeFolderPath, backendCase.recipeFileName),
                    { recipeText: doublingRecipeContent, excludedObjectApiNames: ['Case'] }
                )).resolves.toBeUndefined();

                expectRefusedBeforeTheConfirmation(backendCase, backendCase.recipeFileName);

            });

            test('escapes a recipe file name that would be a link in the warning', async () => {

                const [fakerJsCase] = backendCases;
                arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`, 'recipe-fakerjs-[x](command:git.push).yml', doublingRecipeContent);

                await extensionCommandService.runFakerGenerationByRecipeFile();

                expect(showWarningMessageSpy).toHaveBeenCalledTimes(1);
                expect(showWarningMessageSpy.mock.calls[0][0]).not.toContain('](command:');

            });

            test.each(backendCases)('still runs a $fakerService recipe that reuses a block by alias', async (backendCase) => {

                arrangeRun(backendCase, `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact`, backendCase.recipeFileName,
                    '- object: Account\n  nickname: Account_1\n  fields: &shared { Description: Acme }\n- object: Contact\n  nickname: Contact_1\n  fields: *shared\n');

                await extensionCommandService.runFakerGenerationByRecipeFile();

                expect(showWarningMessageSpy).not.toHaveBeenCalled();
                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
                expect(readDatasetFolderNames()).toHaveLength(1);

            });

        });

        /*
            #232: a recipe that is not YAML is opened at the line to fix, with a warning naming the
            file, the line and the parser's reason. A recipe from before v3.29.1 (#153) has its
            record-type picklist variants as bare expressions under their TODO, and the warning
            says so and lists them.
        */
        describe('given a recipe that is not YAML (#232)', () => {

            const mocksFolderPath = path.join(__dirname, 'mocks');
            const recipeWriterMocksFolderPath = path.join(__dirname, '..', '..', 'RecipeCockpitService', 'tests', 'mocks', 'recipeWriter');

            const preV3291Cases = [
                { ...backendCases[0], fixtureFileName: 'preV3291-recipe-fakerjs--RelationshipTree_1.yml', bareLineNumbers: [248, 250, 259, 261] },
                { ...backendCases[1], fixtureFileName: 'preV3291-recipe-snowfakery--RelationshipTree_1.yml', bareLineNumbers: [234, 236, 242, 244] }
            ];

            let openFileInEditorAtSelectionSpy: jest.SpyInstance;
            let showWarningMessageSpy: jest.SpyInstance;

            const arrangeRecipeContent = (backendCase: typeof backendCases[number], recipeContent: string) => {

                arrangeRun(backendCase, `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact`);
                return writeWorkspaceFile(
                    `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact/${backendCase.recipeFileName}`,
                    recipeContent
                );

            };

            const expectNothingGenerated = (backendCase: typeof backendCases[number]) => {

                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
                expect(backendCase.processorPrototype.generateFakeDataBySelectedRecipeFile).not.toHaveBeenCalled();
                expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
                expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', 'FakeDataSets'))).toBeFalse();

            };

            beforeEach(() => {
                jest.spyOn(ConfigurationService, 'getGeneratedRecipesFolderPath').mockReturnValue('treecipe/GeneratedRecipes');
                openFileInEditorAtSelectionSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditorAtSelection').mockResolvedValue(undefined);
                showWarningMessageSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
                // A jest.fn FROM THE vscode MOCK FACTORY, WHICH KEEPS EVERY EARLIER TEST'S CALLS
                (vscode.window.showInformationMessage as jest.Mock).mockClear();
            });

            describe.each([
                ['from the picker', false],
                ['from the Recipe Cockpit\'s recipe file path', true]
            ])('run %s', (_, isRunByRecipeFilePath) => {

                test.each(preV3291Cases)('given a $fakerService recipe from before v3.29.1, selects the first bare variant and lists every one', async (preV3291Case) => {

                    const fixtureContent = fs.readFileSync(path.join(mocksFolderPath, preV3291Case.fixtureFileName), 'utf8');
                    const recipeFilePath = arrangeRecipeContent(preV3291Case, fixtureContent);

                    await extensionCommandService.runFakerGenerationByRecipeFile(isRunByRecipeFilePath ? recipeFilePath : undefined);

                    expectNothingGenerated(preV3291Case);
                    expect(fs.readFileSync(recipeFilePath, 'utf8')).toBe(fixtureContent);

                    const firstBareLine = fixtureContent.split('\n')[preV3291Case.bareLineNumbers[0] - 1];
                    expect(firstBareLine.trimStart().startsWith('${{')).toBeTrue();
                    expect(openFileInEditorAtSelectionSpy).toHaveBeenCalledWith(
                        path.resolve(recipeFilePath),
                        preV3291Case.bareLineNumbers[0] - 1,
                        20,
                        firstBareLine.length
                    );

                    expect(showWarningMessageSpy).toHaveBeenCalledTimes(1);
                    const [shownText] = showWarningMessageSpy.mock.calls[0];
                    expect(shownText).toContain(preV3291Case.recipeFileName);
                    expect(shownText).toContain(`line ${preV3291Case.bareLineNumbers[0]}, column 21: bad indentation of a mapping entry`);
                    expect(shownText).toContain('generated before v3.29.1');
                    expect(shownText).toContain(`Lines ${preV3291Case.bareLineNumbers.join(', ')} are record type picklist variants`);
                    expect(shownText).toContain('Put "# " in front of each, or regenerate');

                });

                test('given a recipe with an unrelated YAML error, puts the cursor on the failing line and column', async () => {

                    const [fakerJsCase] = backendCases;
                    const fixtureContent = fs.readFileSync(path.join(mocksFolderPath, 'unrelatedYamlError-recipe-fakerjs--RelationshipTree_1.yml'), 'utf8');
                    const recipeFilePath = arrangeRecipeContent(fakerJsCase, fixtureContent);

                    await extensionCommandService.runFakerGenerationByRecipeFile(isRunByRecipeFilePath ? recipeFilePath : undefined);

                    expectNothingGenerated(fakerJsCase);
                    expect(fs.readFileSync(recipeFilePath, 'utf8')).toBe(fixtureContent);
                    expect(openFileInEditorAtSelectionSpy).toHaveBeenCalledWith(path.resolve(recipeFilePath), 8, 14, 14);

                    const [shownText] = showWarningMessageSpy.mock.calls[0];
                    expect(shownText).toBe(
                        `Run Faker could not load ${fakerJsCase.recipeFileName}: line 9, column 15: bad indentation of a mapping entry.`
                        + ' The recipe is open at that line. Fix it and run again.'
                    );

                });

            });

            test('given a recipe path that cannot be read, reports it through the error template as before', async () => {

                const [fakerJsCase] = backendCases;
                arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
                const unreadableRecipePath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', fakerJsCase.runFolderName, 'Account-thru-Contact');
                jest.spyOn(VSCodeWorkspaceService, 'promptForDirectoryToGenerateQuickItemsForFileSelection')
                    .mockResolvedValue({ label: fakerJsCase.recipeFileName, detail: unreadableRecipePath });

                await extensionCommandService.runFakerGenerationByRecipeFile();

                expect(ErrorHandlingService.handleCapturedError).toHaveBeenCalledWith(expect.objectContaining({ code: 'EISDIR' }), 'runFakerGenerationByRecipeFile');
                expect(openFileInEditorAtSelectionSpy).not.toHaveBeenCalled();
                expect(showWarningMessageSpy).not.toHaveBeenCalled();

            });

            test('given an error at the end of a file with no final line break, names its last line and puts the cursor at its end', async () => {

                const [fakerJsCase] = backendCases;
                const recipeFilePath = arrangeRecipeContent(fakerJsCase, '- object: Account\n  fields: [1, 2');

                await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath);

                expectNothingGenerated(fakerJsCase);
                expect(openFileInEditorAtSelectionSpy).toHaveBeenCalledWith(path.resolve(recipeFilePath), 1, 15, 15);
                const [shownText] = showWarningMessageSpy.mock.calls[0];
                expect(shownText).toContain('line 2, column 16:');

            });

            test.each(backendCases)('given a $fakerService recipe whose merge keys would exhaust the CPU, names the line and generates nothing (#786)', async (backendCase) => {

                const mergeKeyChainLines = Array.from({ length: 1000 }, (_, linkIndex) =>
                    `    Field${linkIndex}__c: &link${linkIndex} { ${linkIndex === 0 ? '' : `<<: *link${linkIndex - 1}, `}key${linkIndex}: 1 }`);
                const recipeFilePath = arrangeRecipeContent(backendCase, `- object: Account\n  fields:\n${mergeKeyChainLines.join('\n')}\n`);

                await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath);

                expectNothingGenerated(backendCase);
                expect(openFileInEditorAtSelectionSpy).toHaveBeenCalledTimes(1);
                expect(showWarningMessageSpy).toHaveBeenCalledTimes(1);
                const [shownText] = showWarningMessageSpy.mock.calls[0];
                expect(shownText).toMatch(/: line \d+, column \d+: merge keys exceeded maxTotalMergeKeys/);

            });

            test('given yaml.load throws something other than a YAMLException, reports it through the error template as before', async () => {

                const [fakerJsCase] = backendCases;
                const recipeFilePath = arrangeRecipeContent(fakerJsCase, '- object: Account\n');
                const loadFailure = new RangeError('Maximum call stack size exceeded');
                // THE MODULE OBJECT ITSELF: AN import * NAMESPACE IS A COPY OF GETTERS, SO A SPY ON ONE WOULD NOT REACH THE SERVICE'S
                const jsYamlModule: { load: (content: string) => unknown } = jest.requireActual('js-yaml');
                jest.spyOn(jsYamlModule, 'load').mockImplementation(() => { throw loadFailure; });

                await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath);

                expect(ErrorHandlingService.handleCapturedError).toHaveBeenCalledWith(loadFailure, 'runFakerGenerationByRecipeFile');
                expect(openFileInEditorAtSelectionSpy).not.toHaveBeenCalled();
                expect(showWarningMessageSpy).not.toHaveBeenCalled();

            });

            test.each(preV3291Cases)('the $fakerService fixture differs from the current generated recipe only in the bare variant lines', (preV3291Case) => {

                const currentRecipeFileName = preV3291Case.fakerService === 'faker-js'
                    ? 'recipe-fakerjs--RelationshipTree_1.yml'
                    : 'recipe-snowfakery--RelationshipTree_1.yml';
                const currentLines = fs.readFileSync(path.join(recipeWriterMocksFolderPath, currentRecipeFileName), 'utf8').split('\n');
                const fixtureLines = fs.readFileSync(path.join(mocksFolderPath, preV3291Case.fixtureFileName), 'utf8').split('\n');

                expect(fixtureLines.length).toBe(currentLines.length);
                const differingLineNumbers = fixtureLines
                    .map((fixtureLine, lineIndex) => fixtureLine === currentLines[lineIndex] ? 0 : lineIndex + 1)
                    .filter(lineNumber => lineNumber > 0);
                expect(differingLineNumbers).toEqual(preV3291Case.bareLineNumbers);
                differingLineNumbers.forEach(lineNumber => {
                    expect(currentLines[lineNumber - 1]).toBe(fixtureLines[lineNumber - 1].replace('${{', '# ${{'));
                });

                expect(ExtensionCommandService.findBareRecordTypeVariantLineNumbers(fixtureLines.join('\n'))).toEqual(preV3291Case.bareLineNumbers);
                expect(ExtensionCommandService.findBareRecordTypeVariantLineNumbers(currentLines.join('\n'))).toEqual([]);

            });

        });

        describe('findBareRecordTypeVariantLineNumbers', () => {

            test('flags only an expression line directly under a RecordType Options TODO, across line endings', () => {

                const recipeContent = [
                    '    Picklist__c: ${{ a }}',
                    `                    ${RECORD_TYPE_OPTIONS_TODO_MARKER} One -- Below is the faker recipe`,
                    '                    ${{ b }}',
                    `                    ${RECORD_TYPE_OPTIONS_TODO_MARKER} Two -- Below is the faker recipe`,
                    '                    # ${{ c }}',
                    `                    ${RECORD_TYPE_OPTIONS_TODO_MARKER} Two -- SELECT THIS SECTION OF OPTIONS`,
                    '                    - mulch',
                    `                    ${RECORD_TYPE_OPTIONS_TODO_MARKER} Two -- "x" is not an available value`,
                    '    Next__c: ${{ d }}',
                    '                    ${{ e }}',
                    `                    ${RECORD_TYPE_OPTIONS_TODO_MARKER} Three`,
                    '${{ f }}'
                ].join('\r\n');

                expect(ExtensionCommandService.findBareRecordTypeVariantLineNumbers(recipeContent)).toEqual([3, 12]);

            });

        });

        describe('buildRecipeLoadFailureWarning', () => {

            test('escapes the file name and the reason so neither can form a command link', () => {

                const shownText = ExtensionCommandService.buildRecipeLoadFailureWarning('[x](command:git.push).yml', 2, 1, 'unknown tag !<[y](command:z)>', []);

                expect(shownText).not.toMatch(/[[\]()]/);
                expect(shownText).toContain(RecipeYamlScalar.escapeForNotification('[x](command:git.push).yml'));

            });

            test('names a single bare line in the singular', () => {

                expect(ExtensionCommandService.buildRecipeLoadFailureWarning('r.yml', 4, 21, 'bad indentation', [4]))
                    .toContain('Line 4 is a record type picklist variant left uncommented');

            });

            test(`lists at most ${MAXIMUM_LISTED_BARE_RECORD_TYPE_VARIANT_LINES} line numbers and counts the rest`, () => {

                const bareLineNumbers = Array.from({ length: MAXIMUM_LISTED_BARE_RECORD_TYPE_VARIANT_LINES + 3 }, (_, index) => (index + 1) * 2);

                const shownText = ExtensionCommandService.buildRecipeLoadFailureWarning('r.yml', 2, 21, 'bad indentation', bareLineNumbers);

                expect(shownText).toContain(`${bareLineNumbers.slice(0, MAXIMUM_LISTED_BARE_RECORD_TYPE_VARIANT_LINES).join(', ')} and 3 more are`);
                expect(shownText).not.toContain(`, ${bareLineNumbers[MAXIMUM_LISTED_BARE_RECORD_TYPE_VARIANT_LINES]}`);

            });

        });

        test('given the data summary is dismissed, writes no data set', async () => {

            const [fakerJsCase] = backendCases;
            arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
            jest.spyOn(vscode.window, 'showInformationMessage').mockResolvedValue(undefined);

            await extensionCommandService.runFakerGenerationByRecipeFile();

            expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', 'FakeDataSets'))).toBeFalse();
            expect(FakerJSRecipeProcessor.prototype.generateFakeDataBySelectedRecipeFile).not.toHaveBeenCalled();

        });

        test('given a recipe outside GeneratedRecipes, reports the error before generating any data', async () => {

            const [fakerJsCase] = backendCases;
            arrangeRun(fakerJsCase, `treecipe/GeneratedRecipes/${fakerJsCase.runFolderName}/Account-thru-Contact`);
            const outsideRecipeFilePath = writeWorkspaceFile('elsewhere/team..v2/my..recipe.yml', '- object: Account\n');
            jest.spyOn(VSCodeWorkspaceService, 'promptForDirectoryToGenerateQuickItemsForFileSelection')
                .mockResolvedValue({ label: 'my..recipe.yml', detail: outsideRecipeFilePath });

            await extensionCommandService.runFakerGenerationByRecipeFile();

            expect(ErrorHandlingService.handleCapturedError).toHaveBeenCalledWith(expect.any(Error), 'runFakerGenerationByRecipeFile');
            const [[capturedError]] = (ErrorHandlingService.handleCapturedError as jest.Mock).mock.calls;
            expect(capturedError.message).toContain('is not inside the GeneratedRecipes folder');
            ['elsewhere', 'team..v2', 'my..recipe.yml', workspaceRoot].forEach(pathPart => expect(capturedError.message).not.toContain(pathPart));
            expect(FakerJSRecipeProcessor.prototype.generateFakeDataBySelectedRecipeFile).not.toHaveBeenCalled();
            expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', 'FakeDataSets'))).toBeFalse();

        });


        /*
            The Recipe Cockpit's Run Faker hands the handler its tree's recipe file. The picker is
            skipped, but nothing else is: the modal still asks, the configured backend still runs,
            and a path the picker could not have offered is refused before anything is read.
        */
        describe('given a recipe file path', () => {

            const arrangeRecipeFilePath = (backendCase: typeof backendCases[number]) => {

                arrangeRun(backendCase, `treecipe/GeneratedRecipes/${backendCase.runFolderName}/Account-thru-Contact`);
                return path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', backendCase.runFolderName, 'Account-thru-Contact', backendCase.recipeFileName);

            };

            const expectNothingRun = (backendCase: typeof backendCases[number]) => {

                expect(backendCase.processorPrototype.generateFakeDataBySelectedRecipeFile).not.toHaveBeenCalled();
                expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
                expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', 'FakeDataSets'))).toBeFalse();
                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();

            };

            beforeEach(() => {
                jest.spyOn(ConfigurationService, 'getGeneratedRecipesFolderPath').mockReturnValue('treecipe/GeneratedRecipes');
                jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
                // A jest.fn FROM THE vscode MOCK FACTORY, WHICH KEEPS EVERY EARLIER TEST'S CALLS
                (vscode.window.showInformationMessage as jest.Mock).mockClear();
            });

            test.each(backendCases)('given $fakerService, skips the picker, keeps the modal and runs the configured backend on that file', async (backendCase) => {

                const recipeFilePath = arrangeRecipeFilePath(backendCase);

                await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath);

                expect(VSCodeWorkspaceService.promptForDirectoryToGenerateQuickItemsForFileSelection).not.toHaveBeenCalled();
                expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(expect.any(String), { modal: true }, 'Generate Data');
                expect(backendCase.processorPrototype.generateFakeDataBySelectedRecipeFile).toHaveBeenCalledWith(recipeFilePath);
                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();

                const [datasetFolderName] = readDatasetFolderNames();
                expect(readWrittenDatasetSource(datasetFolderName)).toMatchObject({
                    recipeRunFolderName: backendCase.runFolderName,
                    recipeTreeFolderName: 'Account-thru-Contact',
                    recipeFileName: backendCase.recipeFileName,
                    fakerService: backendCase.fakerService
                });
                expect(fs.readdirSync(path.join(workspaceRoot, 'treecipe', 'FakeDataSets', datasetFolderName, 'BaseArtifactFiles')))
                    .toContain(`originalRecipe-${backendCase.recipeFileName}`);

            });

            // THE CHECKS RUN ON THE RESOLVED PATH, SO THE RESOLVED PATH IS WHAT IS READ AND HANDED TO THE BACKEND
            test('given a relative path, runs the resolved path the checks ran on', async () => {

                const [fakerJsCase] = backendCases;
                const recipeFilePath = arrangeRecipeFilePath(fakerJsCase);

                await extensionCommandService.runFakerGenerationByRecipeFile(path.relative(process.cwd(), recipeFilePath));

                expect(fakerJsCase.processorPrototype.generateFakeDataBySelectedRecipeFile).toHaveBeenCalledWith(recipeFilePath);
                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();

            });

            test('given no path, the palette still prompts with the picker', async () => {

                const [fakerJsCase] = backendCases;
                arrangeRecipeFilePath(fakerJsCase);

                await extensionCommandService.runFakerGenerationByRecipeFile();

                expect(VSCodeWorkspaceService.promptForDirectoryToGenerateQuickItemsForFileSelection).toHaveBeenCalledWith('treecipe/GeneratedRecipes', 'Select recipe file to process', 'faker-js');
                expect(readDatasetFolderNames()).toHaveLength(1);

            });

            test.each([
                { description: 'a file outside the workspace', relativeFilePath: null },
                { description: 'a recipe inside the workspace but outside GeneratedRecipes', relativeFilePath: 'elsewhere/recipe-fakerjs--Account-2026-09-01T08-00-00.yml' },
                { description: 'a path that climbs out of GeneratedRecipes', relativeFilePath: 'treecipe/GeneratedRecipes/../recipe-fakerjs--Account-2026-09-01T08-00-00.yml' },
                { description: 'a .yaml file', relativeFilePath: 'treecipe/GeneratedRecipes/recipe-fakerjs-2026-09-01T08-00-00/Account-thru-Contact/recipe-fakerjs--Account-2026-09-01T08-00-00.yaml' },
                { description: 'a file that is not a recipe', relativeFilePath: 'treecipe/GeneratedRecipes/recipe-fakerjs-2026-09-01T08-00-00/treecipeObjectsWrapper-2026-09-01T08-00-00.json' },
                { description: 'a .yml in a tree\'s RunArtifacts folder (#470)', relativeFilePath: 'treecipe/GeneratedRecipes/recipe-fakerjs-2026-09-01T08-00-00/Account-thru-Contact/RunArtifacts/OrgOperations/qa/recipe-fakerjs--Account-2026-09-01T08-00-00.yml' }
            ])('refuses $description and runs nothing', async ({ relativeFilePath }) => {

                const [fakerJsCase] = backendCases;
                arrangeRecipeFilePath(fakerJsCase);

                const outsideWorkspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'run-faker-outside-'));
                const refusedFilePath = relativeFilePath === null
                    ? path.join(outsideWorkspaceRoot, 'treecipe', 'GeneratedRecipes', fakerJsCase.recipeFileName)
                    : path.join(workspaceRoot, relativeFilePath);
                fs.mkdirSync(path.dirname(refusedFilePath), { recursive: true });
                fs.writeFileSync(refusedFilePath, '- object: Account\n');

                try {
                    await extensionCommandService.runFakerGenerationByRecipeFile(refusedFilePath);
                } finally {
                    fs.rmSync(outsideWorkspaceRoot, { recursive: true, force: true });
                }

                expect(VSCodeWorkspaceService.showWarningMessage).toHaveBeenCalledTimes(1);
                expectNothingRun(fakerJsCase);

            });

            test('given a recipe file deleted after the cockpit rendered it, says it no longer exists and runs nothing', async () => {

                const [fakerJsCase] = backendCases;
                const recipeFilePath = arrangeRecipeFilePath(fakerJsCase);
                fs.unlinkSync(recipeFilePath);

                await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath);

                expect(VSCodeWorkspaceService.showWarningMessage).toHaveBeenCalledWith(`The recipe file "${fakerJsCase.recipeFileName}" no longer exists, so no data was generated.`);
                expectNothingRun(fakerJsCase);

            });

            test.each([
                { recipeBackendIndex: 0, selectedFakerService: 'snowfakery', expectedMessage: 'This recipe was generated for faker-js — switch with "Select Faker Implementation".' },
                { recipeBackendIndex: 1, selectedFakerService: 'faker-js', expectedMessage: 'This recipe was generated for snowfakery — switch with "Select Faker Implementation".' }
            ])('given a $selectedFakerService selection and a recipe for the other backend, refuses before generating', async ({ recipeBackendIndex, selectedFakerService, expectedMessage }) => {

                const recipeBackendCase = backendCases[recipeBackendIndex];
                const recipeFilePath = arrangeRecipeFilePath(recipeBackendCase);
                jest.spyOn(ConfigurationService, 'getSelectedDataFakerServiceConfig').mockReturnValue(selectedFakerService);
                backendCases.forEach(backendCase => jest.spyOn(backendCase.processorPrototype, 'generateFakeDataBySelectedRecipeFile'));

                await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath);

                expect(VSCodeWorkspaceService.showWarningMessage).toHaveBeenCalledWith(expectedMessage);
                backendCases.forEach(backendCase => expectNothingRun(backendCase));

            });

            test('given the modal is cancelled, writes nothing', async () => {

                const [fakerJsCase] = backendCases;
                const recipeFilePath = arrangeRecipeFilePath(fakerJsCase);
                jest.spyOn(vscode.window, 'showInformationMessage').mockResolvedValue(undefined);

                await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath);

                expect(FakerJSRecipeProcessor.prototype.generateFakeDataBySelectedRecipeFile).not.toHaveBeenCalled();
                expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', 'FakeDataSets'))).toBeFalse();

            });

            // #115: THE PATH REACHES SNOWFAKERY AS ONE argv ELEMENT, NEVER THROUGH A SHELL
            test('given snowfakery, hands the recipe path to execFile as an argument with no shell', async () => {

                const [, snowfakeryCase] = backendCases;
                const recipeFilePath = arrangeRecipeFilePath(snowfakeryCase);
                (SnowfakeryRecipeProcessor.prototype.generateFakeDataBySelectedRecipeFile as jest.Mock).mockRestore();
                const execFileSpy = jest.spyOn(childProcess, 'execFile').mockImplementation(((_command: string, _args: string[], _options: unknown, execFileCallback: (...callbackArgs: unknown[]) => void) => {
                    execFileCallback(null, snowfakeryCase.fakerOutput, '');
                    return {} as childProcess.ChildProcess;
                }) as unknown as typeof childProcess.execFile);
                const execSpy = jest.spyOn(childProcess, 'exec');

                await extensionCommandService.runFakerGenerationByRecipeFile(recipeFilePath);

                expect(execFileSpy).toHaveBeenCalledTimes(1);
                const [command, commandArguments, execFileOptions] = execFileSpy.mock.calls[0] as unknown as [string, string[], Record<string, unknown>];
                expect(command).toBe('snowfakery');
                expect(commandArguments).toEqual([recipeFilePath, '--output-format', 'json']);
                expect(execFileOptions).not.toHaveProperty('shell');
                expect(execSpy).not.toHaveBeenCalled();
                expect(ErrorHandlingService.handleCapturedError).not.toHaveBeenCalled();
                expect(readDatasetFolderNames()).toHaveLength(1);

            });

        });

    });

    /*
        One notification per run, naming where the run went, with buttons to it (#206). It replaces
        3N + 1 toasts that named nothing.
    */
    describe('generateRecipeFromConfigurationDetail completion notification', () => {

        const workspaceRoot = '/workspace';
        const runFolderPath = `${workspaceRoot}/treecipe/GeneratedRecipes/recipe-fakerjs-2026-10-08T12-00-00`;
        const accountRecipeFilePath = `${runFolderPath}/Account-thru-Contact/recipe-fakerjs--Account-thru-Contact-2026-10-08T12-00-00.yml`;
        const leadRecipeFilePath = `${runFolderPath}/Lead-ONLY/recipe-fakerjs--Lead-ONLY-2026-10-08T12-00-00.yml`;

        let showCreatedFilesNotificationSpy: jest.SpyInstance;
        let handleCapturedErrorSpy: jest.SpyInstance;
        let createRecipeFilesSpy: jest.SpyInstance;

        beforeEach(() => {

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(workspaceRoot);
            jest.spyOn(ConfigurationService, 'getObjectsPathFromTreecipeJSONConfiguration').mockReturnValue('./force-app/main/default/objects');
            jest.spyOn(RecordTypeSelectionConfiguration, 'readSavedRecordTypeSelection').mockReturnValue(undefined);
            jest.spyOn(RecipeFakerServiceFactory, 'getFakerImplementationByExtensionConfigSelection').mockReturnValue(new FakerJSRecipeFakerService());
            jest.spyOn(GlobalValueSetSingleton.getInstance(), 'initialize').mockResolvedValue(undefined);
            jest.spyOn(DirectoryProcessor.prototype, 'processAllObjectsAndRelationships').mockResolvedValue({} as any);
            createRecipeFilesSpy = jest.spyOn(DirectoryProcessor.prototype, 'createRecipeFilesInSubdirectory')
                .mockResolvedValue({ runFolderPath: runFolderPath, recipeFilePaths: [accountRecipeFilePath, leadRecipeFilePath] });

            handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);
            showCreatedFilesNotificationSpy = jest.spyOn(VSCodeWorkspaceService, 'showCreatedFilesNotification').mockResolvedValue(undefined);

        });

        test('given a run of two trees, shows ONE notification naming the run folder and the tree count', async () => {

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();
            expect(showCreatedFilesNotificationSpy).toHaveBeenCalledTimes(1);
            expect(showCreatedFilesNotificationSpy).toHaveBeenCalledWith(
                'Generated 2 relationship-tree recipes in "treecipe/GeneratedRecipes/recipe-fakerjs-2026-10-08T12-00-00".',
                [
                    { label: REVEAL_IN_EXPLORER_ACTION_LABEL, targetPath: runFolderPath, kind: 'revealInExplorer' },
                    { label: OPEN_RECIPE_ACTION_LABEL, targetPath: accountRecipeFilePath, kind: 'openInEditor' }
                ]
            );

        });

        test('given a snowfakery run of one tree, names it in the singular and opens that recipe', async () => {

            const snowfakeryRunFolderPath = `${workspaceRoot}/treecipe/GeneratedRecipes/recipe-2026-10-08T12-00-00`;
            const snowfakeryRecipeFilePath = `${snowfakeryRunFolderPath}/Lead-ONLY/recipe--Lead-ONLY-2026-10-08T12-00-00.yml`;
            createRecipeFilesSpy.mockResolvedValue({ runFolderPath: snowfakeryRunFolderPath, recipeFilePaths: [snowfakeryRecipeFilePath] });

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            const [message, actions] = showCreatedFilesNotificationSpy.mock.calls[0];
            expect(message).toBe('Generated 1 relationship-tree recipe in "treecipe/GeneratedRecipes/recipe-2026-10-08T12-00-00".');
            expect(actions[1]).toEqual({ label: OPEN_RECIPE_ACTION_LABEL, targetPath: snowfakeryRecipeFilePath, kind: 'openInEditor' });

        });

        test('given a run that wrote no recipe, offers only Reveal in Explorer', async () => {

            createRecipeFilesSpy.mockResolvedValue({ runFolderPath: runFolderPath, recipeFilePaths: [] });

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            const [message, actions] = showCreatedFilesNotificationSpy.mock.calls[0];
            expect(message).toContain('Generated 0 relationship-tree recipes');
            expect(actions).toEqual([{ label: REVEAL_IN_EXPLORER_ACTION_LABEL, targetPath: runFolderPath, kind: 'revealInExplorer' }]);

        });

        test('given a run folder whose name carries link syntax, the message cannot render it as a command link', async () => {

            createRecipeFilesSpy.mockResolvedValue({ runFolderPath: `${workspaceRoot}/[run](command:workbench.action.terminal.new)`, recipeFilePaths: [] });

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            const [message] = showCreatedFilesNotificationSpy.mock.calls[0];
            expect(message).not.toContain('[run](command:');

        });

        test('given the Recipe Cockpit\'s suppression option, generates the run and shows no notification', async () => {

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail({ isCompletionNotificationSuppressed: true });

            expect(createRecipeFilesSpy).toHaveBeenCalled();
            expect(showCreatedFilesNotificationSpy).not.toHaveBeenCalled();

        });

        test.each([
            ['a truthy non-boolean', { isCompletionNotificationSuppressed: 'true' }],
            ['a string', 'isCompletionNotificationSuppressed'],
            ['null', null],
            ['an array', [true]],
            ['a vscode Uri, as a context-menu invocation passes', { fsPath: '/workspace/treecipe' }]
        ])('given %s as the command argument, still shows the notification -- only the exact option suppresses', async (_description, generateTreecipeOptions) => {

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail(generateTreecipeOptions);

            expect(showCreatedFilesNotificationSpy).toHaveBeenCalledTimes(1);

        });

        test('given a record type selection option, hands the walk that selection (#193)', async () => {

            const processAllObjectsSpy = jest.spyOn(DirectoryProcessor.prototype, 'processAllObjectsAndRelationships').mockResolvedValue({} as any);

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail({ recordTypeSelection: { Account: ['Partner', 'Customer'] } });

            const recordTypeSelection = processAllObjectsSpy.mock.calls[0][2] as RecordTypeSelection;
            expect(recordTypeSelection).toBeInstanceOf(RecordTypeSelection);
            expect(recordTypeSelection.getDeveloperNames('Account')).toEqual(['Partner', 'Customer']);
            expect(showCreatedFilesNotificationSpy).toHaveBeenCalledTimes(1);

        });

        test.each([
            ['no argument', undefined],
            ['no recordTypeSelection', { isCompletionNotificationSuppressed: true }],
            ['a recordTypeSelection that is not an object', { recordTypeSelection: 'Account.Partner' }]
        ])('given %s, hands the walk no record type selection', async (_description, generateTreecipeOptions) => {

            const processAllObjectsSpy = jest.spyOn(DirectoryProcessor.prototype, 'processAllObjectsAndRelationships').mockResolvedValue({} as any);

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail(generateTreecipeOptions);

            expect(processAllObjectsSpy.mock.calls[0][2]).toBeUndefined();

        });

        describe('given a record type selection saved in treecipe.config.json (#196)', () => {

            let readSavedSpy: jest.SpyInstance;
            let processAllObjectsSpy: jest.SpyInstance;

            const savedSelectionOf = () => new SavedRecordTypeSelection([['Account', ['Partner']]], [['Account', ['Customer', 'Partner']]]);

            beforeEach(() => {
                readSavedSpy = jest.spyOn(RecordTypeSelectionConfiguration, 'readSavedRecordTypeSelection');
                processAllObjectsSpy = jest.spyOn(DirectoryProcessor.prototype, 'processAllObjectsAndRelationships').mockResolvedValue({} as any);
                (vscode.window.showWarningMessage as jest.Mock).mockReset();
                (vscode.commands.executeCommand as jest.Mock).mockReset();
                (RecordTypeSelectionConfiguration as any).shownRecordTypeSelectionWarnings.clear();
            });

            test('uses it without asking, says so, and offers Change record types', async () => {

                const savedSelection = savedSelectionOf();
                readSavedSpy.mockReturnValue(savedSelection);
                // THE WALK FINDS ACCOUNT WITH THE RECORD TYPES IT WAS SAVED AGAINST, SO THERE IS NOTHING TO WARN ABOUT
                processAllObjectsSpy.mockImplementation(async (unusedUri: unknown, unusedProgress: unknown, recordTypeSelection: RecordTypeSelection) => {
                    recordTypeSelection.resolve('Account', { Customer: new RecordTypeWrapper(), Partner: new RecordTypeWrapper() });
                    return {} as any;
                });

                await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

                expect(processAllObjectsSpy.mock.calls[0][2]).toBe(savedSelection);
                const [message, fileActions, commandActions] = showCreatedFilesNotificationSpy.mock.calls[0];
                expect(message).toContain(SAVED_RECORD_TYPE_SELECTION_USED_MESSAGE);
                expect(fileActions.map((action: { label: string }) => action.label)).toEqual([REVEAL_IN_EXPLORER_ACTION_LABEL, OPEN_RECIPE_ACTION_LABEL]);
                expect(commandActions.map((action: { label: string }) => action.label)).toEqual([CHANGE_RECORD_TYPES_ACTION_LABEL]);
                expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

                await commandActions[0].run();
                expect(vscode.commands.executeCommand).toHaveBeenCalledWith('treecipe.openRecipeCockpit', { focusRecordTypes: true });

            });

            test('reuses it for the Recipe Cockpit\'s Generate Treecipe button, which suppresses the notification', async () => {

                const savedSelection = savedSelectionOf();
                readSavedSpy.mockReturnValue(savedSelection);

                await new ExtensionCommandService().generateRecipeFromConfigurationDetail({ isCompletionNotificationSuppressed: true });

                expect(processAllObjectsSpy.mock.calls[0][2]).toBe(savedSelection);
                expect(showCreatedFilesNotificationSpy).not.toHaveBeenCalled();

            });

            test.each([
                ['a selection', { recordTypeSelection: { Account: ['Customer'] } }],
                ['Use defaults\' empty selection', { recordTypeSelection: {} }],
                ['a selection that fails its check', { recordTypeSelection: 'Account.Customer' }]
            ])('given %s handed to the command, uses that and never reads the saved one', async (unusedDescription, generateTreecipeOptions) => {

                readSavedSpy.mockReturnValue(savedSelectionOf());

                await new ExtensionCommandService().generateRecipeFromConfigurationDetail(generateTreecipeOptions);

                expect(readSavedSpy).not.toHaveBeenCalled();
                expect(processAllObjectsSpy.mock.calls[0][2]).not.toBeInstanceOf(SavedRecordTypeSelection);
                expect(showCreatedFilesNotificationSpy.mock.calls[0]).toHaveLength(2);

            });

            test('given none saved, generates and notifies exactly as before', async () => {

                readSavedSpy.mockReturnValue(undefined);

                await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

                expect(processAllObjectsSpy.mock.calls[0][2]).toBeUndefined();
                expect(showCreatedFilesNotificationSpy.mock.calls[0]).toHaveLength(2);
                expect(showCreatedFilesNotificationSpy.mock.calls[0][0]).not.toContain(SAVED_RECORD_TYPE_SELECTION_USED_MESSAGE);

            });

            test('given every saved entry dropped, does not claim the saved record types were used, on any run of the session', async () => {

                readSavedSpy.mockImplementation(() => new SavedRecordTypeSelection([['Account', ['Gone']]]));
                processAllObjectsSpy.mockImplementation(async (unusedUri: unknown, unusedProgress: unknown, recordTypeSelection: RecordTypeSelection) => {
                    recordTypeSelection.resolve('Account', { Customer: new RecordTypeWrapper() });
                    return {} as any;
                });

                await new ExtensionCommandService().generateRecipeFromConfigurationDetail();
                await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

                expect(vscode.window.showWarningMessage).toHaveBeenCalledTimes(1);
                showCreatedFilesNotificationSpy.mock.calls.forEach(notificationCall => {
                    expect(notificationCall).toHaveLength(2);
                    expect(notificationCall[0]).not.toContain(SAVED_RECORD_TYPE_SELECTION_USED_MESSAGE);
                });

            });

            test('warns ONCE about what the walk found, and Change record types opens the tab on that object', async () => {

                const accountRecordTypes = { Customer: new RecordTypeWrapper(), Partner: new RecordTypeWrapper(), Vendor: new RecordTypeWrapper() };
                readSavedSpy.mockImplementation(savedSelectionOf);
                processAllObjectsSpy.mockImplementation(async (unusedUri: unknown, unusedProgress: unknown, recordTypeSelection: RecordTypeSelection) => {
                    recordTypeSelection.resolve('Account', accountRecordTypes);
                    return {} as any;
                });
                (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(CHANGE_RECORD_TYPES_ACTION_LABEL);

                await new ExtensionCommandService().generateRecipeFromConfigurationDetail();
                await new ExtensionCommandService().generateRecipeFromConfigurationDetail();
                await new Promise(resolve => setImmediate(resolve));

                expect(vscode.window.showWarningMessage).toHaveBeenCalledTimes(1);
                const [warning, actionLabel] = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0];
                expect(warning).toContain('"Account" ("Vendor")');
                expect(actionLabel).toBe(CHANGE_RECORD_TYPES_ACTION_LABEL);
                expect(vscode.commands.executeCommand).toHaveBeenCalledWith('treecipe.openRecipeCockpit', { focusRecordTypes: true, objectApiName: 'Account' });

            });

        });

        test('given writing the run fails, reports the error and shows no success notification', async () => {

            createRecipeFilesSpy.mockRejectedValue(new Error('EACCES: permission denied'));

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            expect(handleCapturedErrorSpy).toHaveBeenCalled();
            expect(handleCapturedErrorSpy.mock.calls[0][1]).toBe('generateRecipeFromConfigurationDetail');
            expect(showCreatedFilesNotificationSpy).not.toHaveBeenCalled();

        });

        test('given a toast nobody answers, the command still settles', async () => {

            showCreatedFilesNotificationSpy.mockReturnValue(new Promise(() => undefined));

            await expect(new ExtensionCommandService().generateRecipeFromConfigurationDetail()).resolves.toBeUndefined();

        });

    });

    /*
        #216. The run sits behind a cancellable progress notification. The token here is one the test
        flips, so a cancel is observed at the exact phase the command reached rather than up front.
    */
    describe('generateRecipeFromConfigurationDetail progress', () => {

        const workspaceRoot = '/workspace';
        const runFolderPath = `${workspaceRoot}/treecipe/GeneratedRecipes/recipe-fakerjs-2026-10-09T12-00-00`;

        let cancellationToken: { isCancellationRequested: boolean, onCancellationRequested: jest.Mock };
        let reportedMessages: string[];
        let processAllObjectsSpy: jest.SpyInstance;
        let createRecipeFilesSpy: jest.SpyInstance;
        let handleCapturedErrorSpy: jest.SpyInstance;
        let showCreatedFilesNotificationSpy: jest.SpyInstance;

        beforeEach(() => {

            cancellationToken = { isCancellationRequested: false, onCancellationRequested: jest.fn() };
            reportedMessages = [];
            (vscode.window.withProgress as jest.Mock).mockClear();
            (vscode.window.showInformationMessage as jest.Mock).mockClear();
            (vscode.window.withProgress as jest.Mock).mockImplementation((_progressOptions, task) => task(
                { report: ({ message }: { message: string }) => reportedMessages.push(message) },
                cancellationToken
            ));

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(workspaceRoot);
            jest.spyOn(ConfigurationService, 'getObjectsPathFromTreecipeJSONConfiguration').mockReturnValue('./force-app/main/default/objects');
            jest.spyOn(RecordTypeSelectionConfiguration, 'readSavedRecordTypeSelection').mockReturnValue(undefined);
            jest.spyOn(RecipeFakerServiceFactory, 'getFakerImplementationByExtensionConfigSelection').mockReturnValue(new FakerJSRecipeFakerService());
            jest.spyOn(GlobalValueSetSingleton.getInstance(), 'initialize').mockResolvedValue(undefined);
            processAllObjectsSpy = jest.spyOn(DirectoryProcessor.prototype, 'processAllObjectsAndRelationships').mockResolvedValue({} as any);
            createRecipeFilesSpy = jest.spyOn(DirectoryProcessor.prototype, 'createRecipeFilesInSubdirectory')
                .mockResolvedValue({ runFolderPath: runFolderPath, recipeFilePaths: [] });
            handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);
            showCreatedFilesNotificationSpy = jest.spyOn(VSCodeWorkspaceService, 'showCreatedFilesNotification').mockResolvedValue(undefined);

        });

        // THE vscode FACTORY'S jest.fn IS SHARED FILE-WIDE AND restoreMocks DOES NOT RESTORE IT, SO THE NEVER-CANCELLED DEFAULT IS PUT BACK BY HAND
        afterEach(() => {
            (vscode.window.withProgress as jest.Mock).mockImplementation((_progressOptions, task) => task(
                { report: jest.fn() },
                { isCancellationRequested: false, onCancellationRequested: jest.fn() }
            ));
        });

        test('given a run, opens ONE cancellable notification titled Generate Treecipe and reports its phases in order', async () => {

            processAllObjectsSpy.mockImplementation(async (_objectsUri, generationProgress) => {
                generationProgress.report('Scanning objects…');
                generationProgress.report('Building relationship trees…');
                return {} as any;
            });

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            expect(vscode.window.withProgress).toHaveBeenCalledTimes(1);
            expect((vscode.window.withProgress as jest.Mock).mock.calls[0][0]).toEqual({
                location: vscode.ProgressLocation.Notification,
                title: GENERATE_TREECIPE_PROGRESS_TITLE,
                cancellable: true
            });
            expect(reportedMessages).toEqual([
                'Reading global value sets…',
                'Scanning objects…',
                'Building relationship trees…',
                'Writing recipe files… (cannot be cancelled)'
            ]);
            expect(showCreatedFilesNotificationSpy).toHaveBeenCalledTimes(1);

        });

        test.each([
            ['./../../.ssh', 'is outside this workspace.'],
            ['/home/someone/.ssh', 'is an absolute path.'],
        ])('given the objects path %p, abandons the command before any directory is read', async (configuredObjectsPath, expectedReason) => {

            (ConfigurationService.getObjectsPathFromTreecipeJSONConfiguration as jest.Mock).mockReturnValue(configuredObjectsPath);
            const initializeSpy = jest.spyOn(GlobalValueSetSingleton.getInstance(), 'initialize');

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            expect(vscode.window.withProgress).not.toHaveBeenCalled();
            expect(initializeSpy).not.toHaveBeenCalled();
            expect(processAllObjectsSpy).not.toHaveBeenCalled();
            expect(createRecipeFilesSpy).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy).toHaveBeenCalledTimes(1);
            expect(handleCapturedErrorSpy.mock.calls[0][0].message).toContain(`is ${JSON.stringify(configuredObjectsPath)}, which ${expectedReason}`);

        });

        test.each([
            ['./force-app/main/default/objects/', ['force-app', 'main', 'default']],
            ['./', []],
        ])('given the objects path %p, reads global value sets from a folder inside the workspace', async (configuredObjectsPath, expectedParentSegments) => {

            (ConfigurationService.getObjectsPathFromTreecipeJSONConfiguration as jest.Mock).mockReturnValue(configuredObjectsPath);
            const initializeSpy = jest.spyOn(GlobalValueSetSingleton.getInstance(), 'initialize').mockResolvedValue(undefined);

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            expect(initializeSpy.mock.calls[0][0]).toBe(path.resolve(workspaceRoot, ...expectedParentSegments));

        });

        test('given an objects path with no ./ prefix, walks the objects directory rather than "<workspace>/undefined"', async () => {

            (ConfigurationService.getObjectsPathFromTreecipeJSONConfiguration as jest.Mock).mockReturnValue('force-app/main/default/objects');

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            expect(processAllObjectsSpy.mock.calls[0][0].fsPath).toBe(path.resolve(workspaceRoot, 'force-app', 'main', 'default', 'objects'));

        });

        test('given the walk is handed the progress port, its cancel reads the notification\'s token', async () => {

            let isCancellationRequestedDuringWalk: boolean | undefined;
            processAllObjectsSpy.mockImplementation(async (_objectsUri, generationProgress) => {
                cancellationToken.isCancellationRequested = true;
                isCancellationRequestedDuringWalk = generationProgress.isCancellationRequested();
                return {} as any;
            });

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            expect(isCancellationRequestedDuringWalk).toBe(true);

        });

        test.each([
            ['reading the global value sets', 'globalValueSets'],
            ['scanning the objects', 'walk'],
            ['building the relationship trees, after the walk returned', 'afterWalk']
        ])('given a cancel while %s, writes no run, shows the cancelled message and reports no error', async (_description, cancelPoint) => {

            if ( cancelPoint === 'globalValueSets' ) {
                jest.spyOn(GlobalValueSetSingleton.getInstance(), 'initialize').mockImplementation(async () => {
                    cancellationToken.isCancellationRequested = true;
                });
            } else if ( cancelPoint === 'walk' ) {
                processAllObjectsSpy.mockRejectedValue(new RecipeGenerationCancelledError());
            } else {
                processAllObjectsSpy.mockImplementation(async () => {
                    cancellationToken.isCancellationRequested = true;
                    return {} as any;
                });
            }

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            if ( cancelPoint === 'globalValueSets' ) {
                expect(processAllObjectsSpy).not.toHaveBeenCalled();
            }
            expect(createRecipeFilesSpy).not.toHaveBeenCalled();
            expect(showCreatedFilesNotificationSpy).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();
            expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(GENERATE_TREECIPE_CANCELLED_MESSAGE);
            expect(reportedMessages).not.toContain('Writing recipe files… (cannot be cancelled)');

        });

        test('given a cancel once writing has started, the run is still written whole and reported', async () => {

            createRecipeFilesSpy.mockImplementation(async () => {
                cancellationToken.isCancellationRequested = true;
                return { runFolderPath: runFolderPath, recipeFilePaths: [] };
            });

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            expect(showCreatedFilesNotificationSpy).toHaveBeenCalledTimes(1);
            expect(vscode.window.showInformationMessage).not.toHaveBeenCalledWith(GENERATE_TREECIPE_CANCELLED_MESSAGE);

        });

        test('given the Recipe Cockpit\'s suppression option and a cancel, settles quietly so the cockpit can reload', async () => {

            processAllObjectsSpy.mockRejectedValue(new RecipeGenerationCancelledError());

            await expect(new ExtensionCommandService().generateRecipeFromConfigurationDetail({ isCompletionNotificationSuppressed: true }))
                .resolves.toBeUndefined();

            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();
            expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(GENERATE_TREECIPE_CANCELLED_MESSAGE);

        });

        test('given a failure inside the notification, still reports it through ErrorHandlingService and not as a cancel', async () => {

            processAllObjectsSpy.mockRejectedValue(new Error('EACCES: permission denied'));

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            expect(handleCapturedErrorSpy).toHaveBeenCalledTimes(1);
            expect(handleCapturedErrorSpy.mock.calls[0][1]).toBe('generateRecipeFromConfigurationDetail');
            expect(vscode.window.showInformationMessage).not.toHaveBeenCalledWith(GENERATE_TREECIPE_CANCELLED_MESSAGE);

        });

        test('given no workspace, fails as before without opening a notification', async () => {

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(undefined);

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            expect(vscode.window.withProgress).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy).toHaveBeenCalledTimes(1);

        });

    });

    describe('initiateTreecipeConfigurationSetup', () => {

        test('given a successful setup, delegates to ConfigurationService and reports no error', async () => {

            const createConfigurationFileSpy = jest.spyOn(ConfigurationService, 'createTreecipeJSONConfigurationFile').mockResolvedValue(undefined);
            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

            await new ExtensionCommandService().initiateTreecipeConfigurationSetup();

            expect(createConfigurationFileSpy).toHaveBeenCalled();
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        test('given a failure, routes it through ErrorHandlingService under the command name', async () => {

            jest.spyOn(ConfigurationService, 'createTreecipeJSONConfigurationFile').mockRejectedValue(new Error('setup blew up'));
            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

            await new ExtensionCommandService().initiateTreecipeConfigurationSetup();

            expect(handleCapturedErrorSpy).toHaveBeenCalled();
            expect(handleCapturedErrorSpy.mock.calls[0][1]).toBe('initiateTreecipeConfigurationSetup');

        });

        describe('completion notification (#206)', () => {

            const workspaceRoot = '/workspace';
            const configurationFilePath = `${workspaceRoot}/treecipe/treecipe.config.json`;

            let showCreatedFilesNotificationSpy: jest.SpyInstance;
            let sideBarRefreshSpy: jest.SpyInstance;

            beforeEach(() => {
                jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(workspaceRoot);
                jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);
                showCreatedFilesNotificationSpy = jest.spyOn(VSCodeWorkspaceService, 'showCreatedFilesNotification').mockResolvedValue(undefined);
                sideBarRefreshSpy = jest.spyOn(TreecipeSideBarService, 'refresh').mockImplementation(() => undefined);
            });

            // THE SIDE BAR'S INITIATE CONFIGURATION WELCOME BECOMES THE COMMAND LIST WITHOUT A RELOAD (#456)
            test('given the file was written, refreshes the side bar once; given nothing was written, does not', async () => {

                const createConfigurationFileSpy = jest.spyOn(ConfigurationService, 'createTreecipeJSONConfigurationFile').mockResolvedValue(configurationFilePath);
                await new ExtensionCommandService().initiateTreecipeConfigurationSetup();
                expect(sideBarRefreshSpy).toHaveBeenCalledTimes(1);

                createConfigurationFileSpy.mockResolvedValue(undefined);
                await new ExtensionCommandService().initiateTreecipeConfigurationSetup();
                expect(sideBarRefreshSpy).toHaveBeenCalledTimes(1);

            });

            test('given the file was written, shows one notification naming it with Open and Reveal buttons', async () => {

                jest.spyOn(ConfigurationService, 'createTreecipeJSONConfigurationFile').mockResolvedValue(configurationFilePath);

                await new ExtensionCommandService().initiateTreecipeConfigurationSetup();

                expect(showCreatedFilesNotificationSpy).toHaveBeenCalledTimes(1);
                expect(showCreatedFilesNotificationSpy).toHaveBeenCalledWith('Created "treecipe/treecipe.config.json".', [
                    { label: OPEN_CONFIGURATION_FILE_ACTION_LABEL, targetPath: configurationFilePath, kind: 'openInEditor' },
                    { label: REVEAL_IN_EXPLORER_ACTION_LABEL, targetPath: configurationFilePath, kind: 'revealInExplorer' }
                ]);

            });

            test('given a pick was dismissed and nothing was written, shows no notification', async () => {

                jest.spyOn(ConfigurationService, 'createTreecipeJSONConfigurationFile').mockResolvedValue(undefined);

                await new ExtensionCommandService().initiateTreecipeConfigurationSetup();

                expect(showCreatedFilesNotificationSpy).not.toHaveBeenCalled();

            });

            test('given the write failed, shows no success notification', async () => {

                jest.spyOn(ConfigurationService, 'createTreecipeJSONConfigurationFile').mockRejectedValue(new Error('EACCES'));

                await new ExtensionCommandService().initiateTreecipeConfigurationSetup();

                expect(showCreatedFilesNotificationSpy).not.toHaveBeenCalled();

            });

            test('given a toast nobody answers, the command still settles', async () => {

                jest.spyOn(ConfigurationService, 'createTreecipeJSONConfigurationFile').mockResolvedValue(configurationFilePath);
                showCreatedFilesNotificationSpy.mockReturnValue(new Promise(() => undefined));

                await expect(new ExtensionCommandService().initiateTreecipeConfigurationSetup()).resolves.toBe(configurationFilePath);

            });

            // MISSING-CONFIG RECOVERY RE-RUNS THE ORIGINAL COMMAND ONLY ON A WRITTEN PATH (#101)
            test('resolves to the config file written, or undefined when a pick was dismissed or the write failed', async () => {

                const createConfigurationFileSpy = jest.spyOn(ConfigurationService, 'createTreecipeJSONConfigurationFile').mockResolvedValue(configurationFilePath);
                await expect(new ExtensionCommandService().initiateTreecipeConfigurationSetup()).resolves.toBe(configurationFilePath);

                createConfigurationFileSpy.mockResolvedValue(undefined);
                await expect(new ExtensionCommandService().initiateTreecipeConfigurationSetup()).resolves.toBeUndefined();

                createConfigurationFileSpy.mockRejectedValue(new Error('EACCES'));
                await expect(new ExtensionCommandService().initiateTreecipeConfigurationSetup()).resolves.toBeUndefined();

            });

        });

    });

    describe('changeFakerImplementationService', () => {

        test('given a selected faker service, persists it to both the extension config and the treecipe config file', async () => {

            jest.spyOn(VSCodeWorkspaceService, 'promptForFakerServiceImplementation').mockResolvedValue('faker-js');
            const setExtensionConfigValueSpy = jest.spyOn(ConfigurationService, 'setExtensionConfigValue').mockResolvedValue(true);
            jest.spyOn(ConfigurationService, 'getTreecipeConfigurationDetail').mockReturnValue({
                salesforceObjectsPath: './force-app/main/default/objects',
                dataFakerService: 'snowfakery'
            });
            const updateTreecipeConfigFileSpy = jest.spyOn(ConfigurationService, 'updateTreecipeConfigFile').mockResolvedValue(undefined);
            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

            await new ExtensionCommandService().changeFakerImplementationService();

            expect(setExtensionConfigValueSpy).toHaveBeenCalledWith('selectedFakerService', 'faker-js');
            expect(updateTreecipeConfigFileSpy).toHaveBeenCalledWith(
                expect.objectContaining({ dataFakerService: 'faker-js' })
            );
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        test('given a failure reading the treecipe config, routes it through ErrorHandlingService', async () => {

            jest.spyOn(VSCodeWorkspaceService, 'promptForFakerServiceImplementation').mockResolvedValue('faker-js');
            jest.spyOn(ConfigurationService, 'setExtensionConfigValue').mockResolvedValue(true);
            jest.spyOn(ConfigurationService, 'getTreecipeConfigurationDetail').mockImplementation(() => {
                throw new Error('missing treecipe configuration setup');
            });
            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

            await new ExtensionCommandService().changeFakerImplementationService();

            expect(handleCapturedErrorSpy).toHaveBeenCalled();
            expect(handleCapturedErrorSpy.mock.calls[0][1]).toBe('changeFakerImplementationService');

        });

    });

    describe('runPicklistDependencyCheck', () => {

        const workspaceRoot = '/workspace';
        const classesDirectoryPath = '/workspace/force-app/main/default/classes';

        const authenticatedOrgDetail = {
            targetOrgIdentifier: 'devHub',
            username: 'dev@example.com',
            alias: 'devHub'
        };

        const passingCheckOutcome = {
            passed: true,
            failureCount: 0,
            methodOutcomes: [{ methodName: 'specRegistryIsNotEmpty', passed: true }]
        };

        const failingCheckOutcome = {
            passed: false,
            failureCount: 1,
            methodOutcomes: [
                { methodName: 'Account_picklistDependenciesMatchSourceMetadata', passed: false, message: 'drift' }
            ]
        };

        let extensionCommandService: ExtensionCommandService;
        let handleCapturedErrorSpy: jest.SpyInstance;
        let runPicklistDependencyTestsSpy: jest.SpyInstance;
        let deployPicklistDependencyClassesSpy: jest.SpyInstance;
        let showReportSpy: jest.SpyInstance;

        beforeEach(() => {

            jest.clearAllMocks();

            extensionCommandService = new ExtensionCommandService();

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(workspaceRoot);
            jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
            showReportSpy = jest.spyOn(VSCodeWorkspaceService, 'showPicklistDependencyCheckReport').mockImplementation(() => undefined);

            jest.spyOn(PicklistDependencyTestService, 'resolveDefaultPackageDirectoryPath').mockReturnValue('/workspace/force-app');
            jest.spyOn(PicklistDependencyTestService, 'getClassesDirectoryPath').mockReturnValue(classesDirectoryPath);

            (AuthInfo.listAllAuthorizations as jest.Mock).mockResolvedValue([
                { username: 'dev@example.com', aliases: ['devHub'] }
            ]);

            jest.spyOn(PicklistDependencyCheckService, 'isSpecsTestSuiteDeployedInOrg').mockResolvedValue(true);

            /*
                These scenarios all assume generation has already run. The deploy path now asserts
                that before building its confirmation, so that a workspace with nothing to send gets
                an actionable error instead of an approval dialog offering zero files.
            */
            jest.spyOn(PicklistDependencyCheckService, 'assertDeployableClassesExist')
                .mockReturnValue([`${classesDirectoryPath}/SDTPLDSpecsTest.cls`]);

            runPicklistDependencyTestsSpy = jest.spyOn(PicklistDependencyCheckService, 'runPicklistDependencyTests')
                .mockResolvedValue(passingCheckOutcome);
            deployPicklistDependencyClassesSpy = jest.spyOn(PicklistDependencyCheckService, 'deployPicklistDependencyClasses')
                .mockResolvedValue('Deployed 8 component(s) to the target org.');

            jest.spyOn(SalesforceOrgService, 'promptForAuthorizedOrg')
                .mockResolvedValue(authenticatedOrgDetail);

            // STUBBED BY DEFAULT SO THE SUITE NEVER WRITES TO A REAL TREECIPE DIRECTORY
            jest.spyOn(PicklistDependencyCheckService, 'writeCheckResultArtifacts')
                .mockReturnValue('/workspace/treecipe/PicklistDependencyResults/check-devHub-2026-08-16T14-22-08');

            handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

        });

        test('given a completed run, writes the result artifacts into the treecipe directory', async () => {

            const writeCheckResultArtifactsSpy = jest.spyOn(PicklistDependencyCheckService, 'writeCheckResultArtifacts')
                .mockReturnValue('/workspace/treecipe/PicklistDependencyResults/check-devHub-2026-08-16T14-22-08');

            await extensionCommandService.runPicklistDependencyCheck();

            expect(writeCheckResultArtifactsSpy).toHaveBeenCalledWith(
                expect.stringContaining('treecipe/PicklistDependencyResults'),
                'devHub',
                expect.any(String),
                passingCheckOutcome
            );

            // THE USER IS TOLD WHERE THE ARTIFACTS LANDED, NOT LEFT TO GO LOOKING
            expect((vscode.window.showInformationMessage as jest.Mock).mock.calls[0][0])
                .toContain('check-devHub-2026-08-16T14-22-08');

        });

        test('given a cancelled run, writes no artifacts', async () => {

            const writeCheckResultArtifactsSpy = jest.spyOn(PicklistDependencyCheckService, 'writeCheckResultArtifacts');
            jest.spyOn(SalesforceOrgService, 'promptForAuthorizedOrg').mockResolvedValue(undefined);

            await extensionCommandService.runPicklistDependencyCheck();

            expect(writeCheckResultArtifactsSpy).not.toHaveBeenCalled();

        });

        test('given a deployed test class and passing tests, reports the result and shows the report', async () => {

            await extensionCommandService.runPicklistDependencyCheck();

            expect(runPicklistDependencyTestsSpy).toHaveBeenCalledWith('devHub', expect.any(Function));
            expect(showReportSpy).toHaveBeenCalled();
            expect((vscode.window.showInformationMessage as jest.Mock).mock.calls[0][0]).toContain('passed');
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        test('given failing tests, warns rather than reporting success', async () => {

            runPicklistDependencyTestsSpy.mockResolvedValue(failingCheckOutcome);

            await extensionCommandService.runPicklistDependencyCheck();

            expect(showReportSpy).toHaveBeenCalled();
            expect(VSCodeWorkspaceService.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining('failed'));

        });

        test('given no authenticated orgs, warns and never shows an empty quick pick', async () => {

            (SalesforceOrgService.promptForAuthorizedOrg as jest.Mock).mockRestore();
            jest.spyOn(SalesforceOrgService, 'listConnectedOrgAuthorizations').mockResolvedValue({ connectionStatesByUsername: new Map() });
            (AuthInfo.listAllAuthorizations as jest.Mock).mockResolvedValue([]);
            const fakeQuickPick = buildFakeOrgQuickPick();

            await extensionCommandService.runPicklistDependencyCheck();

            expect(fakeQuickPick.items).toEqual([]);
            expect(fakeQuickPick.hide).toHaveBeenCalled();
            expect(runPicklistDependencyTestsSpy).not.toHaveBeenCalled();
            expect(VSCodeWorkspaceService.showWarningMessage).toHaveBeenCalledWith(NO_AUTHORIZED_ORGS_MESSAGE);

        });

        test('offers only the orgs the Salesforce CLI reports connected, in a busy quick pick that fills once it answers', async () => {

            (SalesforceOrgService.promptForAuthorizedOrg as jest.Mock).mockRestore();
            jest.spyOn(SalesforceOrgService, 'listConnectedOrgAuthorizations').mockResolvedValue({
                connectionStatesByUsername: new Map([['dev@example.com', 'connected'], ['old@example.com', 'expired']])
            });
            (AuthInfo.listAllAuthorizations as jest.Mock).mockResolvedValue([
                { username: 'dev@example.com', aliases: ['devHub'] },
                { username: 'old@example.com', aliases: ['old'] }
            ]);
            const fakeQuickPick = buildFakeOrgQuickPick({ acceptLabel: 'devHub' });

            await extensionCommandService.runPicklistDependencyCheck();

            expect(fakeQuickPick.busyHistory).toEqual([true, false]);
            expect(fakeQuickPick.items.map((item: any) => item.label)).toEqual(['devHub']);
            expect(runPicklistDependencyTestsSpy).toHaveBeenCalledWith('devHub', expect.any(Function));

        });

        test('given a dismissed org quick pick, exits silently and runs nothing', async () => {

            jest.spyOn(SalesforceOrgService, 'promptForAuthorizedOrg').mockResolvedValue(undefined);

            await extensionCommandService.runPicklistDependencyCheck();

            expect(runPicklistDependencyTestsSpy).not.toHaveBeenCalled();
            expect(deployPicklistDependencyClassesSpy).not.toHaveBeenCalled();
            expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        test('given a missing test class and a declined deploy prompt, deploys nothing and runs nothing', async () => {

            jest.spyOn(PicklistDependencyCheckService, 'isSpecsTestSuiteDeployedInOrg').mockResolvedValue(false);
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);

            await extensionCommandService.runPicklistDependencyCheck();

            expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
                expect.stringContaining('does not exist, or no longer contains'),
                { modal: true },
                'Deploy and Run'
            );
            expect(deployPicklistDependencyClassesSpy).not.toHaveBeenCalled();
            expect(runPicklistDependencyTestsSpy).not.toHaveBeenCalled();
            expect((vscode.window.showInformationMessage as jest.Mock).mock.calls[0][0]).toContain('Nothing was deployed');

        });

        test('given a missing test class and a confirmed deploy, deploys then runs the check', async () => {

            jest.spyOn(PicklistDependencyCheckService, 'isSpecsTestSuiteDeployedInOrg').mockResolvedValue(false);
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue('Deploy and Run');

            await extensionCommandService.runPicklistDependencyCheck();

            expect(deployPicklistDependencyClassesSpy).toHaveBeenCalledWith(classesDirectoryPath, 'devHub', expect.any(Function));
            expect(runPicklistDependencyTestsSpy).toHaveBeenCalledWith('devHub', expect.any(Function));

        });

        /*
            The confirmation lists the files that will be sent, so a workspace where generation never
            ran must fail BEFORE the modal. Otherwise the user approves a dialog offering zero files
            and only then learns they needed to run Generate first.
        */
        test('given no generated classes on disk, refuses before showing the deploy confirmation', async () => {

            jest.spyOn(PicklistDependencyCheckService, 'isSpecsTestSuiteDeployedInOrg').mockResolvedValue(false);

            jest.spyOn(PicklistDependencyCheckService, 'assertDeployableClassesExist').mockImplementation(() => {
                throw new Error('No picklist dependency classes were found in "/workspace/classes". Run "Generate Picklist Dependency Tests" first, then run the command again.');
            });

            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);
            (vscode.window.showWarningMessage as jest.Mock).mockClear();

            await extensionCommandService.runPicklistDependencyCheck();

            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
            expect(deployPicklistDependencyClassesSpy).not.toHaveBeenCalled();
            expect(runPicklistDependencyTestsSpy).not.toHaveBeenCalled();

            const reportedError = handleCapturedErrorSpy.mock.calls[0][0] as Error;
            expect(reportedError.message).toContain('Generate Picklist Dependency Tests');

        });

        test('given the Salesforce CLI is unavailable, routes the error through ErrorHandlingService', async () => {

            runPicklistDependencyTestsSpy.mockRejectedValue(new Error('The Salesforce CLI ("sf") is not installed or not on PATH.'));

            await extensionCommandService.runPicklistDependencyCheck();

            expect(handleCapturedErrorSpy).toHaveBeenCalled();
            expect(handleCapturedErrorSpy.mock.calls[0][0].message).toContain('not installed or not on PATH');
            expect(handleCapturedErrorSpy.mock.calls[0][1]).toBe('runPicklistDependencyCheck');

        });

        test('given a cancelled test run, says whether the job was aborted in the org and writes nothing (#503)', async () => {

            const abortedMessage = 'Picklist dependency check cancelled. The test run 7070000000000AAAAA was aborted in "devHub" (1 queued test class(es) stopped).';
            runPicklistDependencyTestsSpy.mockRejectedValue(new PicklistDependencyTestRunCancelledError(abortedMessage));
            const writeCheckResultArtifactsSpy = jest.spyOn(PicklistDependencyCheckService, 'writeCheckResultArtifacts');

            await extensionCommandService.runPicklistDependencyCheck();

            expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(abortedMessage);
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();
            expect(showReportSpy).not.toHaveBeenCalled();
            expect(writeCheckResultArtifactsSpy).not.toHaveBeenCalled();

        });

        test('given a cancel, hands the test run a function the progress cancel calls (#503)', async () => {

            const cancelTestRun = jest.fn();
            runPicklistDependencyTestsSpy.mockImplementation(async (_targetOrgIdentifier: string, registerCancellation: (cancel: () => void) => void) => {
                registerCancellation(cancelTestRun);
                return passingCheckOutcome;
            });

            let cancellationListener: (() => void) | undefined;
            (vscode.window.withProgress as jest.Mock).mockImplementationOnce(async (_options: unknown, task: (progress: unknown, token: unknown) => Promise<unknown>) =>
                task({ report: jest.fn() }, {
                    isCancellationRequested: false,
                    onCancellationRequested: (listener: () => void) => { cancellationListener = listener; }
                }));

            await extensionCommandService.runPicklistDependencyCheck();

            cancellationListener();
            expect(cancelTestRun).toHaveBeenCalledTimes(1);

        });

    });


    describe('openPicklistDependencyExplorer', () => {

        const workspaceRoot = '/workspace';
        const objectsDirectoryPath = '/workspace/force-app/main/default/objects';
        const stateFieldSourceFilePath = `${objectsDirectoryPath}/Chain_Example__c/fields/State__c.field-meta.xml`;

        const chainSpecDetail: IPicklistDependencySpecDetail = {
            objectApiName: 'Chain_Example__c',
            fieldApiName: 'State__c',
            controllingFieldApiName: 'Country__c',
            expectations: [{ controllingValue: 'USA', dependentValues: ['Ohio'], forbiddenValues: ['Ontario'] }]
        };

        const manifestFilePath = '/workspace/treecipe/PicklistDependencySpecs/manifest.json';

        function buildStubManifest(specDetails: IPicklistDependencySpecDetail[] = [chainSpecDetail],
                                    recordTypeSpecDetails: IRecordTypePicklistDependencySpecDetail[] = [],
                                    skippedFields: IPicklistDependencySkippedField[] = []) {

            return PicklistDependencyManifestService.buildManifest(
                { specDetails, recordTypeSpecDetails, skippedFieldWarnings: skippedFields.map(skippedField => skippedField.warning), skippedFields },
                objectsDirectoryPath,
                '/workspace/force-app/main/default/classes',
                '9.9.9',
                '2026-01-01T00:00:00Z',
                'stub-fingerprint'
            );

        }

        function stubLoadedManifest(manifest = buildStubManifest()) {

            jest.spyOn(PicklistDependencyManifestService, 'loadManifest')
                .mockReturnValue({ state: 'loaded', message: '', manifest, manifestFilePath });

        }

        let extensionCommandService: ExtensionCommandService;
        let handleCapturedErrorSpy: jest.SpyInstance;
        let createdWebviewPanel: any;
        let receivedMessageHandler: (panelMessage: any) => Promise<void>;
        let registeredDisposeHandler: () => void;
        const registeredMessageSubscriptions: { dispose: jest.Mock }[] = [];
        const postedPanelMessages: any[] = [];

        /*
            Turned off by the few tests that need to observe the window BEFORE the panel is listening
            -- what the host stores, and what it refuses to act on, while nothing is on screen yet.
        */
        let isPanelReadyAutoAnnounced = true;

        // THE MODEL THE PANEL WAS LAST TOLD TO RENDER, WHICH IS WHAT "RENDERED" MEANS NOW THAT IT IS POSTED
        function getRenderedViewModel(): IPicklistDependencyExplorerViewModel {

            const renderMessages = postedPanelMessages.filter(postedMessage => postedMessage.command === 'renderModel');
            return renderMessages[renderMessages.length - 1]?.model;

        }

        // WHAT A REVEAL WOULD BE ANSWERED WITH: THE HOST'S OWN COPY, WHICH THE LATE FRESHNESS ANSWER UPDATES
        function getReplayRenderMessage(): any {

            return (ExtensionCommandService as any).picklistDependencyExplorerRenderMessage;

        }

        function getPostedPhaseMessages(): string[] {

            return postedPanelMessages
                .filter(postedMessage => postedMessage.command === 'loadPhase')
                .map(postedMessage => postedMessage.message);

        }

        beforeEach(() => {

            extensionCommandService = new ExtensionCommandService();

            /*
                These live on the module factory rather than on a spy, so restoreMocks does not
                reach them and their call history would otherwise carry between tests.
            */
            (vscode.window.createWebviewPanel as jest.Mock).mockClear();
            (vscode.commands.executeCommand as jest.Mock).mockClear();

            // THE PREVIEW OPT IN IS OFFERED THROUGH THIS ONE, SO ITS CALL HISTORY WOULD CARRY BETWEEN TESTS TOO
            (vscode.window.showInformationMessage as jest.Mock).mockClear();
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(undefined);

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(workspaceRoot);
            jest.spyOn(ConfigurationService, 'getObjectsPathFromTreecipeJSONConfiguration')
                .mockReturnValue('./force-app/main/default/objects');
            jest.spyOn(fs, 'existsSync').mockReturnValue(true);

            jest.spyOn(PicklistDependencyTestService, 'collectSpecDetailsByObjectsDirectory')
                .mockResolvedValue({ specDetails: [chainSpecDetail], recordTypeSpecDetails: [], skippedFieldWarnings: [], skippedFields: [] });

            /*
                The manifest is the panel's normal source now, so it is stubbed for every test here
                and overridden by the few that assert the no-manifest paths. It is built through the
                real buildManifest rather than hand written, so these tests exercise the same shape
                the generate command writes rather than one that could drift from it.
            */
            stubLoadedManifest();

            handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

            postedPanelMessages.length = 0;
            isPanelReadyAutoAnnounced = true;

            createdWebviewPanel = {
                reveal: jest.fn(),
                dispose: jest.fn(),
                onDidDispose: jest.fn().mockImplementation(disposeHandler => {
                    registeredDisposeHandler = disposeHandler;
                    return { dispose: jest.fn() };
                }),
                webview: {
                    html: '',
                    /*
                        The model reaches the panel through here now rather than through the html, so
                        what was posted IS the render. Tests that used to read the document read this.
                    */
                    postMessage: jest.fn().mockImplementation((hostMessage: any) => {
                        postedPanelMessages.push(hostMessage);
                        return Promise.resolve(true);
                    }),
                    /*
                        A real webview announces itself once its document has loaded, and the host
                        posts nothing until it does. The fake does the same on the next turn of the
                        event loop, so these tests exercise the handshake rather than a host that
                        posts into the void -- the load yields between phases, so this lands mid-load
                        exactly as it does in a window.
                    */
                    onDidReceiveMessage: jest.fn().mockImplementation(messageHandler => {
                        receivedMessageHandler = messageHandler;
                        const messageSubscription = { dispose: jest.fn() };
                        registeredMessageSubscriptions.push(messageSubscription);
                        if (isPanelReadyAutoAnnounced) {
                            setImmediate(() => messageHandler({ command: 'ready' }));
                        }
                        return messageSubscription;
                    })
                }
            };

            registeredMessageSubscriptions.length = 0;

            /*
                The panel is held on the class so it can be reused across invocations, which means it
                also survives between tests unless it is cleared.
            */
            (ExtensionCommandService as any).picklistDependencyExplorerPanel = undefined;
            (ExtensionCommandService as any).picklistDependencyExplorerMessageSubscription = undefined;
            (ExtensionCommandService as any).picklistDependencyExplorerRenderMessage = undefined;
            (ExtensionCommandService as any).picklistDependencyExplorerLoadPhaseMessage = '';
            (ExtensionCommandService as any).picklistDependencyExplorerLoadFailedMessage = undefined;
            (ExtensionCommandService as any).picklistDependencyExplorerIsPanelReady = false;

            (vscode.window.createWebviewPanel as jest.Mock).mockReturnValue(createdWebviewPanel);
            (vscode.commands.executeCommand as jest.Mock).mockResolvedValue(undefined);

        });

        test('given collected dependencies, opens a scripted webview panel carrying the rendered model', async () => {

            await extensionCommandService.openPicklistDependencyExplorer();

            expect(vscode.window.createWebviewPanel).toHaveBeenCalledWith(
                PICKLIST_DEPENDENCY_EXPLORER_VIEW_TYPE,
                'Picklist Dependency Explorer',
                vscode.ViewColumn.One,
                { enableScripts: true, localResourceRoots: [] }
            );

            expect(createdWebviewPanel.webview.html).toContain('Picklist Dependency Explorer');
            expect(createdWebviewPanel.webview.html).toContain(`default-src 'none'`);

            // THE STRUCTURE IS POSTED, NOT EMBEDDED -- THE DOCUMENT IS A SHELL THAT KNOWS NOTHING ABOUT THIS ORG
            expect(createdWebviewPanel.webview.html).not.toContain('State__c');
            expect(getRenderedViewModel().objects[0].rootNodes[0].fieldApiName).toBe('State__c');

            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        /*
            The panel never looks at a check run. Asserted on the CONFIGURATION read rather than on
            the absence of a results overlay, because that read is the first step of the whole
            coupling: as long as the command never resolves the results folder, no later step can
            reach one. It is also the assertion that fails loudly if the results path is threaded
            back in for some other purpose.
        */
        test('never resolves the picklist dependency results folder -- the panel reads no run at all', async () => {

            const resultsFolderPathSpy = jest.spyOn(ConfigurationService, 'getPicklistDependencyResultsFolderPath');

            await extensionCommandService.openPicklistDependencyExplorer();

            expect(resultsFolderPathSpy).not.toHaveBeenCalled();
            expect(getRenderedViewModel().objects[0].rootNodes[0].fieldApiName).toBe('State__c');
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        /*
            The two actions that opened Apex are gone from the host as well as from the panel. A
            message posting either is answered with nothing -- there is no allow-list for it to be
            matched against, which is what makes "the model named it" still the whole gate.
        */
        test('given a message asking to open a generated class or a run report, opens nothing', async () => {

            const openFileInEditorSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);

            await extensionCommandService.openPicklistDependencyExplorer();

            await receivedMessageHandler({
                command: 'openSpecMethod',
                specFilePath: '/workspace/force-app/main/default/classes/SDTPLDChainExampleSpecs.cls',
                methodName: 'specForState'
            });
            await receivedMessageHandler({
                command: 'openRunReport',
                reportFilePath: '/workspace/treecipe/PicklistDependencyResults/report.md',
                methodName: 'testChainExample'
            });

            expect(openFileInEditorSpy).not.toHaveBeenCalled();

        });

        test('given a reveal message naming a field the model contains, reveals and opens that field file', async () => {

            const openFileInEditorSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);

            await extensionCommandService.openPicklistDependencyExplorer();

            await receivedMessageHandler({ command: 'revealFieldSource', sourceFilePath: stateFieldSourceFilePath });

            expect(vscode.commands.executeCommand).toHaveBeenCalledWith('revealInExplorer', { fsPath: stateFieldSourceFilePath });
            expect(openFileInEditorSpy).toHaveBeenCalledWith(stateFieldSourceFilePath);

        });

        /*
            The panel is the one surface this feature exposes to content it did not author, so a
            posted path the model never named must not reach the editor at all.
        */
        test('given a reveal message naming a path the model never produced, opens nothing', async () => {

            const openFileInEditorSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);

            await extensionCommandService.openPicklistDependencyExplorer();

            await receivedMessageHandler({ command: 'revealFieldSource', sourceFilePath: '/etc/passwd' });

            expect(vscode.commands.executeCommand).not.toHaveBeenCalled();
            expect(openFileInEditorSpy).not.toHaveBeenCalled();

        });

        test('given a message that is not a reveal request, opens nothing', async () => {

            const openFileInEditorSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);

            await extensionCommandService.openPicklistDependencyExplorer();

            await receivedMessageHandler({ command: 'somethingElse', sourceFilePath: stateFieldSourceFilePath });

            expect(vscode.commands.executeCommand).not.toHaveBeenCalled();
            expect(openFileInEditorSpy).not.toHaveBeenCalled();

        });

        test('given the field file has since been deleted, warns rather than opening a missing path', async () => {

            const openFileInEditorSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);
            const showWarningMessageSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);

            await extensionCommandService.openPicklistDependencyExplorer();

            (fs.existsSync as unknown as jest.Mock).mockReturnValue(false);

            await receivedMessageHandler({ command: 'revealFieldSource', sourceFilePath: stateFieldSourceFilePath });

            expect(showWarningMessageSpy).toHaveBeenCalledWith(expect.stringContaining('no longer exists'));
            expect(openFileInEditorSpy).not.toHaveBeenCalled();

        });

        /*
            Slice 3 of #83: a failed combination links to the code that generated it and to the run
            entry that reported it. Each handler below is gated by its OWN allow-list, built from the
            model this render was built from -- a file the model names cannot be combined with a
            method name the model never named.
        */
        test('given a copy reference message naming a combination the model declares, copies exactly that key', async () => {

            const copyTextToClipboardSpy = jest.spyOn(VSCodeWorkspaceService, 'copyTextToClipboard').mockResolvedValue(undefined);
            jest.spyOn(VSCodeWorkspaceService, 'showInformationMessage').mockImplementation(() => undefined);

            await extensionCommandService.openPicklistDependencyExplorer();

            await receivedMessageHandler({ command: 'copyCombinationReference', combinationKey: 'Chain_Example__c.State__c @ USA' });

            expect(copyTextToClipboardSpy).toHaveBeenCalledWith('Chain_Example__c.State__c @ USA');

        });

        test('given a copy reference message naming a combination the model never declared, copies nothing', async () => {

            const copyTextToClipboardSpy = jest.spyOn(VSCodeWorkspaceService, 'copyTextToClipboard').mockResolvedValue(undefined);

            await extensionCommandService.openPicklistDependencyExplorer();

            await receivedMessageHandler({ command: 'copyCombinationReference', combinationKey: 'Anything__c.Else__c @ Whatever' });

            expect(copyTextToClipboardSpy).not.toHaveBeenCalled();

        });

        test('given a manifest carrying record type scopes, renders them from the manifest rather than from metadata', async () => {

            const recordTypeSpecDetail: IRecordTypePicklistDependencySpecDetail = {
                objectApiName: 'Chain_Example__c',
                fieldApiName: 'State__c',
                controllingFieldApiName: 'Country__c',
                recordTypeDeveloperName: 'North_America',
                expectations: [{ controllingValue: 'USA', dependentValues: ['Ohio'], forbiddenValues: [] }]
            };

            stubLoadedManifest(buildStubManifest([chainSpecDetail], [recordTypeSpecDetail]));

            const collectSpecDetailsSpy = jest.spyOn(PicklistDependencyTestService, 'collectSpecDetailsByObjectsDirectory');

            await extensionCommandService.openPicklistDependencyExplorer();

            expect(getRenderedViewModel().objects[0].rootNodes[0].recordTypeScopes[0].recordTypeDeveloperName)
                .toBe('North_America');

            // THE POINT OF THE MANIFEST: THE OPEN PATH DOES NOT RE-WALK THE SOURCE XML AT ALL
            expect(collectSpecDetailsSpy).not.toHaveBeenCalled();

        });

        /*
            The open path reads the manifest and stops. Proving the scan does not happen is the
            acceptance criterion itself -- a panel that still re-derived from metadata would render
            the same rows here and pass every other assertion in this file.
        */
        test('given a manifest, never re-walks the source metadata to build the panel', async () => {

            const collectSpecDetailsSpy = jest.spyOn(PicklistDependencyTestService, 'collectSpecDetailsByObjectsDirectory');

            await extensionCommandService.openPicklistDependencyExplorer();

            expect(collectSpecDetailsSpy).not.toHaveBeenCalled();
            expect(getRenderedViewModel().objects[0].rootNodes[0].fieldApiName).toBe('State__c');

        });

        test('given a manifest, every node names the generated class and spec method that asserts it', async () => {

            await extensionCommandService.openPicklistDependencyExplorer();

            const specMethodName = PicklistDependencyTestService.buildSpecMethodName('Chain_Example__c', 'State__c');
            const testMethodName = PicklistDependencyTestService.buildTestMethodNameByObjectApiName('Chain_Example__c');

            const renderedObjectViewModel = getRenderedViewModel().objects[0];

            expect(renderedObjectViewModel.rootNodes[0].specMethodName).toBe(specMethodName);
            expect(renderedObjectViewModel.testMethodName).toBe(testMethodName);

        });

        test('given no manifest and the preview declined, leaves no panel behind', async () => {

            jest.spyOn(PicklistDependencyManifestService, 'loadManifest')
                .mockReturnValue({ state: 'noManifestFound', message: 'no manifest was found' });

            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(undefined);

            await extensionCommandService.openPicklistDependencyExplorer();

            /*
                The shell is opened before the manifest is read, so that the read has somewhere to
                report itself -- but declining the scan still ends with nothing on screen. Nothing was
                ever rendered into it: a workspace with no manifest fails the read on the existsSync.
            */
            expect(createdWebviewPanel.dispose).toHaveBeenCalled();
            expect(postedPanelMessages.filter(postedMessage => postedMessage.command === 'renderModel')).toHaveLength(0);
            expect(PicklistDependencyTestService.collectSpecDetailsByObjectsDirectory).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        test('given no manifest and the preview accepted, scans metadata and banners every row un-asserted', async () => {

            jest.spyOn(PicklistDependencyManifestService, 'loadManifest')
                .mockReturnValue({ state: 'noManifestFound', message: 'no manifest was found' });
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(PREVIEW_FROM_METADATA_ACTION_LABEL);

            await extensionCommandService.openPicklistDependencyExplorer();

            expect(PicklistDependencyTestService.collectSpecDetailsByObjectsDirectory).toHaveBeenCalled();
            expect(getRenderedViewModel().objects[0].rootNodes[0].fieldApiName).toBe('State__c');
            expect(getRenderedViewModel().modelSource).toBe('metadataPreview');

        });

        /*
            Handled exactly as an unreadable results.json is: a readable message and the structure
            the user CAN be offered, never a blank panel and never a silent fall back that would
            render un-asserted rows as though specs existed for them.
        */
        test('given a malformed manifest, reports it and offers the metadata preview rather than blanking', async () => {

            jest.spyOn(PicklistDependencyManifestService, 'loadManifest')
                .mockReturnValue({
                    state: 'unreadableManifest',
                    message: 'the manifest could not be read as JSON',
                    manifestFilePath: manifestFilePath
                });
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(PREVIEW_FROM_METADATA_ACTION_LABEL);

            await extensionCommandService.openPicklistDependencyExplorer();

            expect((vscode.window.showInformationMessage as jest.Mock).mock.calls[0][0])
                .toContain('could not be read as JSON');
            expect(getRenderedViewModel().modelSource).toBe('metadataPreview');
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        test('given no dependent picklists at all, the preview still opens the panel with the empty state', async () => {

            jest.spyOn(PicklistDependencyManifestService, 'loadManifest')
                .mockReturnValue({ state: 'noManifestFound', message: 'no manifest was found' });

            jest.spyOn(PicklistDependencyTestService, 'collectSpecDetailsByObjectsDirectory')
                .mockResolvedValue({ specDetails: [], recordTypeSpecDetails: [], skippedFieldWarnings: [], skippedFields: [] });
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(PREVIEW_FROM_METADATA_ACTION_LABEL);

            await extensionCommandService.openPicklistDependencyExplorer();

            expect(vscode.window.createWebviewPanel).toHaveBeenCalled();
            expect(postedPanelMessages.filter(postedMessage => postedMessage.command === 'renderModel').pop().emptyStateMessage)
                .toContain('No dependent picklists were found in');
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        test('given a manifest carrying a skipped field, renders it as not asserted rather than omitting it', async () => {

            const skippedField: IPicklistDependencySkippedField = {
                objectApiName: 'Chain_Example__c',
                fieldApiName: 'Unspecced__c',
                warning: 'No "valueSettings" markup found for dependent picklist "Chain_Example__c.Unspecced__c" controlled by "Country__c" -- no spec was generated for this field.',
                reason: 'noValueSettings'
            };

            stubLoadedManifest(buildStubManifest([chainSpecDetail], [], [skippedField]));

            await extensionCommandService.openPicklistDependencyExplorer();

            const renderedSkippedField = getRenderedViewModel().objects[0].skippedFields[0];

            expect(renderedSkippedField.fieldApiName).toBe('Unspecced__c');
            expect(renderedSkippedField.warning).toContain('valueSettings');

        });

        test('given an objects path outside the workspace, opens no panel and names the configured value', async () => {

            (ConfigurationService.getObjectsPathFromTreecipeJSONConfiguration as jest.Mock).mockReturnValue('./../../.ssh');

            await extensionCommandService.openPicklistDependencyExplorer();

            expect(vscode.window.createWebviewPanel).not.toHaveBeenCalled();
            expect(PicklistDependencyTestService.collectSpecDetailsByObjectsDirectory).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy.mock.calls[0][0].message).toContain('"salesforceObjectsPath" in treecipe.config.json is "./../../.ssh", which is outside this workspace.');

        });

        test('given no objects directory on disk, routes the error through ErrorHandlingService', async () => {

            (fs.existsSync as unknown as jest.Mock).mockReturnValue(false);

            await extensionCommandService.openPicklistDependencyExplorer();

            expect(vscode.window.createWebviewPanel).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy).toHaveBeenCalled();
            expect(handleCapturedErrorSpy.mock.calls[0][0].message).toContain('No objects directory found');
            expect(handleCapturedErrorSpy.mock.calls[0][1]).toBe('openPicklistDependencyExplorer');

        });


        test('given the command is run twice, reuses the one panel and reveals it rather than stacking tabs', async () => {

            await extensionCommandService.openPicklistDependencyExplorer();
            await extensionCommandService.openPicklistDependencyExplorer();

            expect(vscode.window.createWebviewPanel).toHaveBeenCalledTimes(1);
            expect(createdWebviewPanel.reveal).toHaveBeenCalledTimes(2);

        });

        /*
            The second render builds a fresh allow-list. A listener left over from the first would
            still be answering reveal messages against the paths it captured, so it is disposed.
        */
        test('given the command is run twice, disposes the previous message listener', async () => {

            await extensionCommandService.openPicklistDependencyExplorer();
            await extensionCommandService.openPicklistDependencyExplorer();

            expect(registeredMessageSubscriptions).toHaveLength(2);
            expect(registeredMessageSubscriptions[0].dispose).toHaveBeenCalled();
            expect(registeredMessageSubscriptions[1].dispose).not.toHaveBeenCalled();

        });

        test('given the panel is closed, drops the reference so the next run creates a new one', async () => {

            await extensionCommandService.openPicklistDependencyExplorer();
            registeredDisposeHandler();
            await extensionCommandService.openPicklistDependencyExplorer();

            expect(vscode.window.createWebviewPanel).toHaveBeenCalledTimes(2);

        });

        test('reports every phase into the panel and the status bar rather than leaving the command looking inert', async () => {

            const statusBarPhaseItem = { text: '', show: jest.fn(), dispose: jest.fn() };
            (vscode.window.createStatusBarItem as jest.Mock).mockReturnValue(statusBarPhaseItem);

            await extensionCommandService.openPicklistDependencyExplorer();

            expect(getPostedPhaseMessages()).toEqual([
                PICKLIST_DEPENDENCY_EXPLORER_LOAD_PHASES.readingManifest,
                PICKLIST_DEPENDENCY_EXPLORER_LOAD_PHASES.buildingView
            ]);

            // THE WALK IS NO LONGER PART OF THE OPEN, SO NOTHING FOLLOWS THE RENDER AND THE STATUS LINE CLEARS WITH IT
            const renderMessage = postedPanelMessages.filter(postedMessage => postedMessage.command === 'renderModel').pop();
            expect(renderMessage.message).toBe('');

            expect(statusBarPhaseItem.show).toHaveBeenCalled();
            expect(statusBarPhaseItem.dispose).toHaveBeenCalled();

        });

        test('opens from the manifest alone, never walking the objects directory', async () => {

            const buildSourceFingerprintSpy = jest.spyOn(PicklistDependencyManifestService, 'buildSourceFingerprint');

            await extensionCommandService.openPicklistDependencyExplorer();

            /*
                The structure a reader opens the panel for is fully derivable from the manifest, so
                nothing in an open touches the objects directory at all. The fingerprint walk that
                used to answer a staleness question here is now only what a GENERATION records.
            */
            expect(buildSourceFingerprintSpy).not.toHaveBeenCalled();
            expect(PicklistDependencyTestService.collectSpecDetailsByObjectsDirectory).not.toHaveBeenCalled();

            expect(getRenderedViewModel().objects[0].rootNodes[0].fieldApiName).toBe('State__c');

        });

        test('given a panel reload after being hidden, replays the model without rebuilding it', async () => {

            const buildExplorerViewModelByManifestSpy = jest.spyOn(PicklistDependencyExplorerService, 'buildExplorerViewModelByManifest');

            await extensionCommandService.openPicklistDependencyExplorer();

            const buildCallCountAfterOpen = buildExplorerViewModelByManifestSpy.mock.calls.length;
            postedPanelMessages.length = 0;

            /*
                retainContextWhenHidden is deliberately off, so revealing a hidden panel reloads the
                document and it asks for its content again. The host answers from what it holds --
                nothing is re-read or re-built.
            */
            await receivedMessageHandler({ command: 'ready' });

            expect(postedPanelMessages.map(postedMessage => postedMessage.command)).toEqual(['renderModel']);
            expect(postedPanelMessages[0].model.objects[0].rootNodes[0].fieldApiName).toBe('State__c');

            expect(buildExplorerViewModelByManifestSpy).toHaveBeenCalledTimes(buildCallCountAfterOpen);

        });

        /*
            The reported bug, from the host's side.

            A webview exception never reaches the extension host, so a panel that threw mid-render
            left the host believing the load had finished: it posted a model, the post succeeded, and
            nothing contradicted it. The panel now says so, and the host routes it to the same place
            a host-side failure goes.
        */
        test('given a panel that could not draw the model, reports it through the same error path as a host-side failure', async () => {

            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => {});

            await extensionCommandService.openPicklistDependencyExplorer();

            await receivedMessageHandler({
                command: 'renderFailed',
                message: "Cannot read properties of undefined (reading 'length')",
                stack: 'TypeError: Cannot read properties of undefined\n    at renderObjects'
            });

            expect(handleCapturedErrorSpy).toHaveBeenCalledTimes(1);

            const reportedError = handleCapturedErrorSpy.mock.calls[0][0];
            const reportedCommandName = handleCapturedErrorSpy.mock.calls[0][1];

            expect(reportedError.message).toContain("Cannot read properties of undefined (reading 'length')");
            expect(reportedError.stack).toContain('at renderObjects');
            expect(reportedCommandName).toBe('openPicklistDependencyExplorer');

        });

        test('given a render failure carrying neither message nor stack, still reports something actionable', async () => {

            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => {});

            await extensionCommandService.openPicklistDependencyExplorer();

            await receivedMessageHandler({ command: 'renderFailed' });

            const reportedError = handleCapturedErrorSpy.mock.calls[0][0];

            expect(reportedError.message).toContain('unknown error');

            // NO STACK FROM THE PANEL LEAVES THE HOST'S OWN, WHICH STILL POINTS AT THE HANDLER
            expect(reportedError.stack).toBeTruthy();

        });

        /*
            A post that succeeds only says the message left the host. The acknowledgement is what
            distinguishes "a model was sent" from "something is on screen" -- the distinction a
            silent render failure erased.
        */
        test('given the panel confirming it drew, records that a model is actually on screen', async () => {

            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => {});

            await extensionCommandService.openPicklistDependencyExplorer();

            await receivedMessageHandler({ command: 'rendered' });

            // AN ACK IS NOT A FAILURE, AND MUST NOT REACH THE ERROR PATH
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        test('given an acknowledgement before any model was posted, answers nothing', async () => {

            jest.spyOn(PicklistDependencyManifestService, 'loadManifest')
                .mockReturnValue({ state: 'noManifestFound', message: 'no manifest was found' });

            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(undefined);

            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => {});

            await extensionCommandService.openPicklistDependencyExplorer();

            handleCapturedErrorSpy.mockClear();

            await receivedMessageHandler({ command: 'rendered' });

            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        test('given a render failure reported before any model was posted, answers nothing', async () => {

            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => {});

            jest.spyOn(PicklistDependencyManifestService, 'loadManifest')
                .mockReturnValue({ state: 'noManifestFound', message: 'no manifest was found' });

            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(undefined);

            await extensionCommandService.openPicklistDependencyExplorer();

            handleCapturedErrorSpy.mockClear();

            await receivedMessageHandler({ command: 'renderFailed', message: 'from nowhere', stack: '' });

            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        /*
            A panel showing an error notice has no rows on screen for an action to have come from,
            and the refusal tracks the CURRENT draw rather than marking the panel permanently.
        */
        test('given a panel that reported it could not draw, refuses actions until it draws again', async () => {

            jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => {});

            await extensionCommandService.openPicklistDependencyExplorer();

            const revealableSourceFilePath = getRenderedViewModel().objects[0].rootNodes[0].sourceFilePath;

            await receivedMessageHandler({ command: 'renderFailed', phase: 'render', message: 'the panel threw', stack: '' });

            (vscode.commands.executeCommand as jest.Mock).mockClear();
            await receivedMessageHandler({ command: 'revealFieldSource', sourceFilePath: revealableSourceFilePath });

            expect(vscode.commands.executeCommand).not.toHaveBeenCalledWith('revealInExplorer', expect.anything());

            /*
                A panel that recovers -- a reveal rebuilds the document and redraws from the model
                the host still holds -- can act again, once it says it drew and the model that
                authorises the action is re-rendered.
            */
            await receivedMessageHandler({ command: 'rendered' });
            await receivedMessageHandler({ command: 'ready' });

            expect((ExtensionCommandService as any).picklistDependencyExplorerIsPanelRenderFailed).toBe(false);

        });

        /*
            A handler that threw AFTER a successful draw leaves the rows on screen and readable.
            Treating that as a dead panel would refuse an action addressing a row the reader is
            looking at -- and the panel's error listener fires for exactly these, long after render.
        */
        test('given a runtime throw after a successful draw, keeps the panel usable', async () => {

            jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => {});
            jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);

            await extensionCommandService.openPicklistDependencyExplorer();

            const revealableSourceFilePath = getRenderedViewModel().objects[0].rootNodes[0].sourceFilePath;

            await receivedMessageHandler({ command: 'renderFailed', phase: 'runtime', message: 'expand handler exploded', stack: '' });

            (vscode.commands.executeCommand as jest.Mock).mockClear();
            await receivedMessageHandler({ command: 'revealFieldSource', sourceFilePath: revealableSourceFilePath });

            expect(vscode.commands.executeCommand).toHaveBeenCalledWith('revealInExplorer', expect.anything());

        });

        test('given a render failure, empties every action allow-list built from the model that is not on screen', async () => {

            jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => {});

            await extensionCommandService.openPicklistDependencyExplorer();

            const revealableSourceFilePath = getRenderedViewModel().objects[0].rootNodes[0].sourceFilePath;

            await receivedMessageHandler({ command: 'renderFailed', phase: 'render', message: 'the panel threw', stack: '' });

            (vscode.commands.executeCommand as jest.Mock).mockClear();

            await receivedMessageHandler({ command: 'revealFieldSource', sourceFilePath: revealableSourceFilePath });

            // THE PATH WAS LEGITIMATE, BUT IT ADDRESSES A ROW NOBODY CAN SEE
            expect(vscode.commands.executeCommand).not.toHaveBeenCalledWith('revealInExplorer', expect.anything());

        });

        /*
            The panel's error listener fires per uncaught error, and the events it covers repeat --
            a throw in the filter's input handler fires on every keystroke. One notification per
            distinct failure, not one per event.
        */
        test('given the same panel failure repeatedly, reports it once rather than once per event', async () => {

            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => {});

            await extensionCommandService.openPicklistDependencyExplorer();

            handleCapturedErrorSpy.mockClear();

            for ( let keystrokeCount = 0; keystrokeCount < 20; keystrokeCount++ ) {
                await receivedMessageHandler({ command: 'renderFailed', phase: 'runtime', message: 'filter handler exploded', stack: '' });
            }

            expect(handleCapturedErrorSpy).toHaveBeenCalledTimes(1);

            // A DIFFERENT FAILURE IS STILL WORTH TELLING
            await receivedMessageHandler({ command: 'renderFailed', phase: 'runtime', message: 'a different explosion', stack: '' });

            expect(handleCapturedErrorSpy).toHaveBeenCalledTimes(2);

        });

        test('given a load that failed, a reveal comes back saying it failed rather than reporting a load still running', async () => {

            jest.spyOn(PicklistDependencyManifestService, 'loadManifest')
                .mockImplementation(() => {
                    throw new Error('manifest read exploded');
                });

            await extensionCommandService.openPicklistDependencyExplorer();

            postedPanelMessages.length = 0;
            await receivedMessageHandler({ command: 'ready' });

            const replayedMessage = postedPanelMessages[0];

            expect(replayedMessage.command).toBe('loadFailed');
            expect(replayedMessage.message).toContain('could not finish loading');

        });

        test('given a mid-load reveal before any model exists, replays the phase it is still on', async () => {

            isPanelReadyAutoAnnounced = false;

            await extensionCommandService.openPicklistDependencyExplorer();

            /*
                Nothing was posted while the panel was not listening -- it was all stored. The first
                thing it receives on announcing itself is the state the load had reached.
            */
            expect(postedPanelMessages).toHaveLength(0);

            (ExtensionCommandService as any).picklistDependencyExplorerRenderMessage = undefined;
            (ExtensionCommandService as any).picklistDependencyExplorerLoadPhaseMessage =
                PICKLIST_DEPENDENCY_EXPLORER_LOAD_PHASES.buildingView;

            await receivedMessageHandler({ command: 'ready' });

            expect(postedPanelMessages[0].command).toBe('loadPhase');
            expect(postedPanelMessages[0].message).toBe(PICKLIST_DEPENDENCY_EXPLORER_LOAD_PHASES.buildingView);

        });

        test('posts the model exactly once per open, never both eagerly and again on the handshake', async () => {

            await extensionCommandService.openPicklistDependencyExplorer();

            /*
                A webview drops what is posted before it loads, so the host stores every message and
                posts on the handshake. Doing BOTH would deliver the model twice and re-render the
                whole panel for nothing -- at this org's size that is a second full serialization of
                the payload.
            */
            const renderMessages = postedPanelMessages.filter(postedMessage => postedMessage.command === 'renderModel');

            expect(renderMessages).toHaveLength(1);

        });

        test('given the panel closed part way through the metadata preview scan, posts nothing and raises no error', async () => {

            jest.spyOn(PicklistDependencyManifestService, 'loadManifest')
                .mockReturnValue({ state: 'noManifestFound', message: 'no manifest was found' });

            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(PREVIEW_FROM_METADATA_ACTION_LABEL);

            /*
                The scan takes seconds and the command now awaits it, so the tab can be closed across
                it -- which was impossible before the panel was opened first. Posting into a disposed
                webview throws, and that throw would reach the error handler and offer to file a
                GitHub issue for the ordinary act of closing a tab.
            */
            jest.spyOn(PicklistDependencyTestService, 'collectSpecDetailsByObjectsDirectory')
                .mockImplementation(async () => {
                    registeredDisposeHandler();
                    return { specDetails: [chainSpecDetail], recordTypeSpecDetails: [], skippedFieldWarnings: [], skippedFields: [] };
                });

            await extensionCommandService.openPicklistDependencyExplorer();

            expect(postedPanelMessages.filter(postedMessage => postedMessage.command === 'renderModel')).toHaveLength(0);
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        test('given the panel closed before the model was built, renders nothing into it and posts nothing', async () => {

            jest.spyOn(PicklistDependencyManifestService, 'buildSpecDetailsByManifest')
                .mockImplementation(manifest => {
                    registeredDisposeHandler();
                    return { specDetails: [chainSpecDetail], recordTypeSpecDetails: [] };
                });

            await extensionCommandService.openPicklistDependencyExplorer();

            expect(postedPanelMessages.filter(postedMessage => postedMessage.command === 'renderModel')).toHaveLength(0);
            expect((ExtensionCommandService as any).picklistDependencyExplorerRenderMessage).toBeUndefined();
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        test('given a panel action before any model has been rendered, refuses it', async () => {

            jest.spyOn(PicklistDependencyManifestService, 'loadManifest')
                .mockImplementation(() => {
                    throw new Error('manifest read exploded');
                });

            const openFileInEditorSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);

            await extensionCommandService.openPicklistDependencyExplorer();

            /*
                The panel exists before any model does, and every allow-list is built FROM a model.
                In that window there is nothing on screen an action could have come from, so each one
                is refused -- the allow-lists start empty rather than starting permissive.
            */
            const copyTextToClipboardSpy = jest.spyOn(VSCodeWorkspaceService, 'copyTextToClipboard').mockResolvedValue(undefined);

            await receivedMessageHandler({ command: 'revealFieldSource', sourceFilePath: stateFieldSourceFilePath });
            await receivedMessageHandler({ command: 'copyCombinationReference', combinationKey: 'Chain_Example__c.State__c @ USA' });

            expect(openFileInEditorSpy).not.toHaveBeenCalled();
            expect(copyTextToClipboardSpy).not.toHaveBeenCalled();
            expect(vscode.commands.executeCommand).not.toHaveBeenCalledWith('revealInExplorer', expect.anything());

        });

        test('given no workspace, routes the error through ErrorHandlingService', async () => {

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(undefined);

            await extensionCommandService.openPicklistDependencyExplorer();

            expect(vscode.window.createWebviewPanel).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy.mock.calls[0][1]).toBe('openPicklistDependencyExplorer');

        });

    });

    /*
        The writeback command. It runs OPPOSITE to Generate, and it is the only command in this
        extension that rewrites a developer's source metadata -- so the thing worth pinning down is
        that nothing reaches disk before the user has seen what would change and agreed to it.
    */
    describe('updatePicklistDependencyMetadata', () => {

        const workspaceRoot = '/workspace';
        const objectsDirectoryPath = '/workspace/force-app/main/default/objects';
        const classesDirectoryPath = '/workspace/force-app/main/default/classes';
        const fieldFilePath = `${objectsDirectoryPath}/Dependency_Example__c/fields/Neighborhood__c.field-meta.xml`;

        const fieldFileContent = `<?xml version="1.0" encoding="UTF-8"?>
<CustomField xmlns="http://soap.sforce.com/2006/04/metadata">
    <fullName>Neighborhood__c</fullName>
    <valueSet>
        <controllingField>City__c</controllingField>
        <valueSetDefinition>
            <value>
                <fullName>ohiocity</fullName>
                <default>false</default>
                <label>ohiocity</label>
            </value>
            <value>
                <fullName>tremont</fullName>
                <default>false</default>
                <label>tremont</label>
            </value>
        </valueSetDefinition>
        <valueSettings>
            <controllingFieldValue>cle</controllingFieldValue>
            <valueName>ohiocity</valueName>
        </valueSettings>
    </valueSet>
</CustomField>
`;

        /*
            The CONTROLLING field's own file. Writeback reads it to check that every controlling
            value the specs name is a value this picklist actually offers, so a mock returning the
            dependent field's markup for it would make "cle" look undeclared.
        */
        const controllingFieldFileContent = `<?xml version="1.0" encoding="UTF-8"?>
<CustomField xmlns="http://soap.sforce.com/2006/04/metadata">
    <fullName>City__c</fullName>
    <valueSet>
        <valueSetDefinition>
            <value>
                <fullName>cle</fullName>
                <default>false</default>
                <label>cle</label>
            </value>
        </valueSetDefinition>
    </valueSet>
</CustomField>
`;

        const apexClassBody = `public class SDTPLDSpecs_Dependency_Example_c {
    public static SDTPicklistDependencySpec specFor_Dependency_Example_c_Neighborhood_c() {
        return SDTPicklistDependencySpec.forField('Dependency_Example__c', 'Neighborhood__c')
                .controlledBy('City__c')
                .expectAtLeast('cle', new List<String>{ 'ohiocity', 'tremont' });
    }
}`;

        let extensionCommandService: ExtensionCommandService;
        let handleCapturedErrorSpy: jest.SpyInstance;
        let writeFileSyncSpy: jest.SpyInstance;

        beforeEach(() => {

            extensionCommandService = new ExtensionCommandService();

            (vscode.window.showInformationMessage as jest.Mock).mockClear();
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(undefined);
            (vscode.window.showWarningMessage as jest.Mock).mockClear();
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(workspaceRoot);
            jest.spyOn(ConfigurationService, 'getObjectsPathFromTreecipeJSONConfiguration')
                .mockReturnValue('./force-app/main/default/objects');
            jest.spyOn(VSCodeWorkspaceService, 'showPicklistDependencyCheckReport').mockImplementation(() => undefined);

            jest.spyOn(PicklistDependencyTestService, 'resolveDefaultPackageDirectoryPath').mockReturnValue('/workspace/force-app/main/default');
            jest.spyOn(PicklistDependencyTestService, 'getClassesDirectoryPath').mockReturnValue(classesDirectoryPath);
            jest.spyOn(PicklistDependencyTestService, 'assertClassesDirectoryContainedInWorkspace').mockImplementation(() => undefined);

            jest.spyOn(fs, 'existsSync').mockReturnValue(true);
            jest.spyOn(fs, 'readdirSync').mockReturnValue(['SDTPLDSpecs_Dependency_Example_c.cls'] as any);
            jest.spyOn(fs, 'readFileSync').mockImplementation((readPath: any) => {

                if ( String(readPath).endsWith('.cls') ) {
                    return apexClassBody as any;
                }

                return ( String(readPath).includes('City__c') ? controllingFieldFileContent : fieldFileContent ) as any;

            });

            /*
                The write sink resolves both paths before writing, to refuse a field file that is a
                symlink out of the objects directory. Identity here is what a tree with no symlinks
                resolves to, so the containment check still runs against these fake paths.
            */
            jest.spyOn(fs, 'realpathSync').mockImplementation((resolvedPath: any) => String(resolvedPath) as any);

            // THE ONE CALL THAT TOUCHES A DEVELOPER'S METADATA -- STUBBED SO NO TEST EVER WRITES ONE
            writeFileSyncSpy = jest.spyOn(fs, 'writeFileSync').mockImplementation(() => undefined);

            handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

        });

        it('given an objects path outside the workspace, reads no field file, writes nothing and names the configured value', async () => {

            (ConfigurationService.getObjectsPathFromTreecipeJSONConfiguration as jest.Mock).mockReturnValue('./../../.ssh');

            await extensionCommandService.updatePicklistDependencyMetadata();

            expect(fs.readFileSync).not.toHaveBeenCalled();
            expect(writeFileSyncSpy).not.toHaveBeenCalled();
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy.mock.calls[0][0].message).toContain('"salesforceObjectsPath" in treecipe.config.json is "./../../.ssh", which is outside this workspace.');

        });

        it('shows what would change and writes nothing until the user agrees', async () => {

            await extensionCommandService.updatePicklistDependencyMetadata();

            const confirmationMessage = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0][0];

            expect(confirmationMessage).toContain('cle unlocks tremont');
            expect(writeFileSyncSpy).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy).not.toHaveBeenCalled();

        });

        it('given the update declined, writes nothing and says so', async () => {

            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);

            await extensionCommandService.updatePicklistDependencyMetadata();

            expect(writeFileSyncSpy).not.toHaveBeenCalled();
            expect((vscode.window.showInformationMessage as jest.Mock).mock.calls.flat().join(' '))
                .toContain('No files were changed');

        });

        it('given the update accepted, writes the transposed metadata', async () => {

            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(UPDATE_METADATA_ACTION_LABEL);

            await extensionCommandService.updatePicklistDependencyMetadata();

            expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);

            const [writtenPath, writtenContent] = writeFileSyncSpy.mock.calls[0];

            expect(writtenPath).toBe(fieldFilePath);

            // THE TRANSPOSE LANDED ON THE tremont BLOCK, WHICH THE FAILURE MESSAGE WOULD NOT HAVE POINTED AT
            expect(writtenContent).toContain('<valueName>tremont</valueName>');

        });

        it('given the deploy declined, leaves the working tree changed and says so explicitly', async () => {

            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(UPDATE_METADATA_ACTION_LABEL);
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(undefined);

            await extensionCommandService.updatePicklistDependencyMetadata();

            expect(writeFileSyncSpy).toHaveBeenCalled();
            expect((vscode.window.showInformationMessage as jest.Mock).mock.calls.flat().join(' '))
                .toContain('NOT deployed');

        });

        it('given the deploy accepted, deploys exactly the files it wrote', async () => {

            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(UPDATE_METADATA_ACTION_LABEL);
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(DEPLOY_UPDATED_METADATA_ACTION_LABEL);

            jest.spyOn(ExtensionCommandService.prototype as any, 'promptForPicklistDependencyTargetOrg').mockResolvedValue('devHub');
            const deploySpy = jest.spyOn(PicklistDependencyCheckService, 'deploySourcePaths').mockResolvedValue('Deployed 1 component(s) to the target org.');

            await extensionCommandService.updatePicklistDependencyMetadata();

            expect(deploySpy).toHaveBeenCalledWith([fieldFilePath], 'devHub', expect.any(Function));

        });

        /*
            The spec asserts "cle unlocks tremont", and the controlling field above declares only
            "cle" -- so the dependent field's write is fine, but nothing is missing on the
            controlling side. Naming a controlling value the picklist does NOT offer is the case
            that has to reach its own file.
        */
        it('given a spec naming a controlling value the controlling field does not declare, writes that field too', async () => {

            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(UPDATE_METADATA_ACTION_LABEL);

            jest.spyOn(PicklistDependencyTestService, 'parseSpecDetailsByApexClassBody').mockReturnValue([{
                objectApiName: 'Dependency_Example__c',
                fieldApiName: 'Neighborhood__c',
                controllingFieldApiName: 'City__c',
                expectations: [{ controllingValue: 'madison', dependentValues: ['ohiocity'] }]
            }]);

            await extensionCommandService.updatePicklistDependencyMetadata();

            const writtenControllingFieldCall = writeFileSyncSpy.mock.calls
                .find(writeCall => String(writeCall[0]).includes('City__c'));

            expect(writtenControllingFieldCall).toBeDefined();
            expect(String(writtenControllingFieldCall[1])).toContain('<fullName>madison</fullName>');

            // AND THE DEPENDENT FIELD IS STILL WRITTEN IN THE SAME RUN
            expect(writeFileSyncSpy.mock.calls.some(writeCall => String(writeCall[0]).includes('Neighborhood__c'))).toBe(true);

        });

        it('given the apex and metadata already agreeing, reports already in sync and writes nothing', async () => {

            jest.spyOn(fs, 'readFileSync').mockImplementation((readPath: any) =>
                String(readPath).endsWith('.cls')
                    ? apexClassBody.replace(`, 'tremont'`, '') as any
                    : fieldFileContent as any);

            await extensionCommandService.updatePicklistDependencyMetadata();

            expect(writeFileSyncSpy).not.toHaveBeenCalled();
            expect((vscode.window.showInformationMessage as jest.Mock).mock.calls.flat().join(' '))
                .toContain('already matches');

        });

        /*
            A class that declares specs but yields none did not parse. Treating that as "no
            dependencies" would silently skip the fields the developer edited -- the exact opposite
            of what they asked for.
        */
        it('given a spec class that cannot be parsed, aborts naming the file and writes nothing', async () => {

            jest.spyOn(fs, 'readFileSync').mockImplementation((readPath: any) =>
                String(readPath).endsWith('.cls')
                    ? `public class X { SDTPicklistDependencySpec.forField('Bad Name!', 'Nope') }` as any
                    : fieldFileContent as any);

            await extensionCommandService.updatePicklistDependencyMetadata();

            expect(writeFileSyncSpy).not.toHaveBeenCalled();
            expect(handleCapturedErrorSpy).toHaveBeenCalled();

            const capturedError = handleCapturedErrorSpy.mock.calls[0][0];
            expect(capturedError.message).toContain('could not be parsed');
            expect(capturedError.message).toContain('Nothing was written');

        });

        it('given no generated spec classes, names the generate command and writes nothing', async () => {

            jest.spyOn(fs, 'readdirSync').mockReturnValue([] as any);

            await extensionCommandService.updatePicklistDependencyMetadata();

            expect(writeFileSyncSpy).not.toHaveBeenCalled();
            expect((vscode.window.showInformationMessage as jest.Mock).mock.calls.flat().join(' '))
                .toContain('Generate Picklist Dependency Tests');

        });

        it('given no workspace, routes the error through ErrorHandlingService', async () => {

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(undefined);

            await extensionCommandService.updatePicklistDependencyMetadata();

            expect(handleCapturedErrorSpy).toHaveBeenCalled();
            expect(writeFileSyncSpy).not.toHaveBeenCalled();

        });

    });

    describe('openRecipeCockpit', () => {

        let extensionCommandService: ExtensionCommandService;

        const enableRecipeCockpitFlag = (isEnabled: boolean) => jest.spyOn(ConfigurationService, 'getExtensionConfigValue')
            .mockImplementation((configKey) => (configKey === 'recipeCockpitEnabled' ? isEnabled : undefined) as any);

        beforeEach(() => {

            extensionCommandService = new ExtensionCommandService();

            /*
                restoreMocks covers jest.spyOn and nothing else, and these two are jest.fn()s from
                the module factory -- so their call history and their queued once-values are shared
                by every test in this file until they are reset here.
            */
            (vscode.window.showWarningMessage as jest.Mock).mockReset();
            (vscode.env.openExternal as jest.Mock).mockReset();

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue('/workspace');

        });

        it('given the workspace has opted in, opens the cockpit panel without prompting again', async () => {

            enableRecipeCockpitFlag(true);
            const openRecipeCockpitPanelSpy = jest.spyOn(RecipeCockpitService, 'openRecipeCockpitPanel')
                .mockResolvedValue({} as any);

            const workspaceState = { get: jest.fn(), update: jest.fn() };

            await extensionCommandService.openRecipeCockpit(workspaceState);

            // THE PANEL LOADS THE LATEST RUN UNDER THE WORKSPACE THE GUARD ABOVE IT CHECKED FOR, AND REMEMBERS DATA-BY-ORG'S ORG IN THE WORKSPACE STATE IT WAS HANDED
            expect(openRecipeCockpitPanelSpy).toHaveBeenCalledWith('/workspace', workspaceState, undefined, undefined);
            // THE WARNING IS THE OPT-IN, NOT A CONFIRMATION -- A WORKSPACE ACCEPTS IT ONCE
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        });

        it.each([
            ['Change record types for an object', { focusRecordTypes: true, objectApiName: 'Account' }, { objectApiName: 'Account' }],
            ['Change record types with no object', { focusRecordTypes: true }, {}],
            ['an object name that is not an api name', { focusRecordTypes: true, objectApiName: 'Account\n[x](command:y)' }, {}],
            ['a truthy non-boolean', { focusRecordTypes: 'true', objectApiName: 'Account' }, undefined],
            ['a vscode Uri', { fsPath: '/workspace' }, undefined],
            // #375: A FAILED INSERT'S "Open Troubleshooting"
            ['Open Troubleshooting', { focusTroubleshooting: true, runFolderName: 'recipe-2026-09-20T10-00-00', treeFolderName: 'Lead-ONLY', troubleshootingSubTab: 'fields' }, { runFolderName: 'recipe-2026-09-20T10-00-00', treeFolderName: 'Lead-ONLY', troubleshootingSubTab: 'fields' }],
            ['Open Troubleshooting naming a path', { focusTroubleshooting: true, runFolderName: '../outside', treeFolderName: 'Lead-ONLY', troubleshootingSubTab: 'fields' }, undefined]
        ])('given %s as the command argument, opens the panel with the matching focus (#196, #375)', async (unusedDescription, openOptions, expectedFocusRequest) => {

            enableRecipeCockpitFlag(true);
            const openRecipeCockpitPanelSpy = jest.spyOn(RecipeCockpitService, 'openRecipeCockpitPanel').mockResolvedValue({} as any);
            const workspaceState = { get: jest.fn(), update: jest.fn() };

            await extensionCommandService.openRecipeCockpit(workspaceState, openOptions);

            expect(openRecipeCockpitPanelSpy).toHaveBeenCalledWith('/workspace', workspaceState, expectedFocusRequest, undefined);

        });

        /*
            The whole of the feature flag is this branch.

            Every later slice renders into a panel that is never created here, so a cockpit the
            reader has not opted in to has no model built, no message posted and nothing on screen
            for a panel action to have come from.
        */
        it('given the workspace has not opted in, warns before anything is opened', async () => {

            enableRecipeCockpitFlag(false);
            const openRecipeCockpitPanelSpy = jest.spyOn(RecipeCockpitService, 'openRecipeCockpitPanel')
                .mockResolvedValue({} as any);
            const setExtensionConfigValueSpy = jest.spyOn(ConfigurationService, 'setExtensionConfigValue')
                .mockResolvedValue(true);
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);

            await extensionCommandService.openRecipeCockpit();

            expect(openRecipeCockpitPanelSpy).not.toHaveBeenCalled();
            // A DISMISSED WARNING WRITES NOTHING -- THE NEXT RUN ASKS AGAIN
            expect(setExtensionConfigValueSpy).not.toHaveBeenCalled();

            const [warningMessage, warningOptions] = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0];
            expect(warningMessage).toBe(RECIPE_COCKPIT_PREVIEW_WARNING_MESSAGE);
            expect(warningOptions.modal).toBe(true);
            expect(warningOptions.detail).toBe(RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL);

        });

        it('given the warning is accepted, writes the workspace flag and opens the panel', async () => {

            enableRecipeCockpitFlag(false);
            const openRecipeCockpitPanelSpy = jest.spyOn(RecipeCockpitService, 'openRecipeCockpitPanel')
                .mockResolvedValue({} as any);
            const setExtensionConfigValueSpy = jest.spyOn(ConfigurationService, 'setExtensionConfigValue')
                .mockResolvedValue(true);
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(ENABLE_RECIPE_COCKPIT_ACTION_LABEL);

            await extensionCommandService.openRecipeCockpit();

            expect(setExtensionConfigValueSpy).toHaveBeenCalledWith('recipeCockpitEnabled', true);
            expect(openRecipeCockpitPanelSpy).toHaveBeenCalledTimes(1);

        });

        /*
            A VS Code dialog closes on whichever button is clicked, so opening the issue list would
            otherwise be the END of the command: the reader would come back from the browser to no
            dialog and have to re-run the command to answer the question they went to research.
        */
        it('given the reader opens the issue list, re-shows the warning rather than ending the command', async () => {

            enableRecipeCockpitFlag(false);
            const openRecipeCockpitPanelSpy = jest.spyOn(RecipeCockpitService, 'openRecipeCockpitPanel')
                .mockResolvedValue({} as any);
            jest.spyOn(ConfigurationService, 'setExtensionConfigValue').mockResolvedValue(true);
            (vscode.window.showWarningMessage as jest.Mock)
                .mockResolvedValueOnce(VIEW_RECIPE_COCKPIT_ISSUES_ACTION_LABEL)
                .mockResolvedValueOnce(ENABLE_RECIPE_COCKPIT_ACTION_LABEL);

            await extensionCommandService.openRecipeCockpit();

            const openedExternalUri = (vscode.env.openExternal as jest.Mock).mock.calls[0][0];
            expect(openedExternalUri.toString()).toBe(RECIPE_COCKPIT_ISSUES_URL);
            expect(vscode.window.showWarningMessage).toHaveBeenCalledTimes(2);
            expect(openRecipeCockpitPanelSpy).toHaveBeenCalledTimes(1);

        });

        /*
            The cockpit traverses a generated recipe and diffs it against an org, both of which are
            workspace artifacts -- and the flag that would record the opt-in is workspace-scoped
            too. Asking first would put a choice in front of a reader that there is nowhere to
            record and nothing to apply it to.
        */
        /*
            The flag is WRITTEN at workspace scope but READ through the merged configuration, and
            it is contributed in package.json -- so a reader can set it once at User scope and
            carry it into a window with no folder open. Checking the flag before the workspace
            would hand that reader a cockpit with nothing to render.
        */
        it('given the flag is enabled at user scope but no workspace folder is open, opens nothing', async () => {

            enableRecipeCockpitFlag(true);
            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(undefined);
            const openRecipeCockpitPanelSpy = jest.spyOn(RecipeCockpitService, 'openRecipeCockpitPanel')
                .mockResolvedValue({} as any);

            await extensionCommandService.openRecipeCockpit();

            expect(openRecipeCockpitPanelSpy).not.toHaveBeenCalled();
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        });

        it('given no workspace folder is open, asks nothing and opens nothing', async () => {

            enableRecipeCockpitFlag(false);
            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(undefined);
            const openRecipeCockpitPanelSpy = jest.spyOn(RecipeCockpitService, 'openRecipeCockpitPanel')
                .mockResolvedValue({} as any);
            const setExtensionConfigValueSpy = jest.spyOn(ConfigurationService, 'setExtensionConfigValue')
                .mockResolvedValue(true);

            await extensionCommandService.openRecipeCockpit();

            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
            expect(setExtensionConfigValueSpy).not.toHaveBeenCalled();
            expect(openRecipeCockpitPanelSpy).not.toHaveBeenCalled();

        });

        /*
            A place kept in workspaceState (#230) is read by the panel the command opens, so a
            workspace that has not opted in, or a window with no folder, never reads it: the
            restored panel goes through the same gate as a new one.
        */
        it.each([
            ['the workspace has not opted in', false, '/workspace'],
            ['no workspace folder is open', true, undefined]
        ])('given a saved place and %s, reads no place and opens nothing', async (_caseName, isEnabled, workspaceRoot) => {

            enableRecipeCockpitFlag(isEnabled as boolean);
            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(workspaceRoot as string | undefined);
            const openRecipeCockpitPanelSpy = jest.spyOn(RecipeCockpitService, 'openRecipeCockpitPanel');
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);
            const workspaceState = { get: jest.fn().mockReturnValue({ version: 1, runFolderName: 'recipe-2026-09-20T10-00-00', trees: [] }), update: jest.fn() };

            await extensionCommandService.openRecipeCockpit(workspaceState);

            expect(openRecipeCockpitPanelSpy).not.toHaveBeenCalled();
            expect(workspaceState.get).not.toHaveBeenCalled();
            expect(workspaceState.update).not.toHaveBeenCalled();

        });

        /*
            The defect this whole issue is about, one level up: a write that did not land used to
            be indistinguishable from one that did, so the reader opted in and was asked again next
            time with nothing said about why.
        */
        it('given the flag cannot be saved, still opens the panel and says the workspace will ask again', async () => {

            enableRecipeCockpitFlag(false);
            const openRecipeCockpitPanelSpy = jest.spyOn(RecipeCockpitService, 'openRecipeCockpitPanel')
                .mockResolvedValue({} as any);
            jest.spyOn(ConfigurationService, 'setExtensionConfigValue').mockResolvedValue(false);
            const showWarningMessageSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage')
                .mockImplementation(() => undefined);
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(ENABLE_RECIPE_COCKPIT_ACTION_LABEL);

            await extensionCommandService.openRecipeCockpit();

            expect(openRecipeCockpitPanelSpy).toHaveBeenCalledTimes(1);
            expect(showWarningMessageSpy).toHaveBeenCalledTimes(1);
            expect(String(showWarningMessageSpy.mock.calls[0][0])).toContain('asked again');

        });

        it('given the issue list is opened and the warning is then cancelled, nothing is enabled', async () => {

            enableRecipeCockpitFlag(false);
            const openRecipeCockpitPanelSpy = jest.spyOn(RecipeCockpitService, 'openRecipeCockpitPanel')
                .mockResolvedValue({} as any);
            const setExtensionConfigValueSpy = jest.spyOn(ConfigurationService, 'setExtensionConfigValue')
                .mockResolvedValue(true);
            (vscode.window.showWarningMessage as jest.Mock)
                .mockResolvedValueOnce(VIEW_RECIPE_COCKPIT_ISSUES_ACTION_LABEL)
                .mockResolvedValueOnce(undefined);

            await extensionCommandService.openRecipeCockpit();

            expect(setExtensionConfigValueSpy).not.toHaveBeenCalled();
            expect(openRecipeCockpitPanelSpy).not.toHaveBeenCalled();

        });

        /*
            A webview that cannot be created leaves nothing on screen to say so, which is the one
            failure mode of a command whose entire job is to put something there.
        */
        it('given the panel cannot be created, routes the error through ErrorHandlingService', async () => {

            enableRecipeCockpitFlag(true);
            jest.spyOn(RecipeCockpitService, 'openRecipeCockpitPanel').mockRejectedValue(new Error('webview could not be created'));
            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError')
                .mockImplementation(() => undefined);

            await extensionCommandService.openRecipeCockpit();

            expect(handleCapturedErrorSpy).toHaveBeenCalled();
            expect(handleCapturedErrorSpy.mock.calls[0][0].message).toContain('webview could not be created');
            expect(handleCapturedErrorSpy.mock.calls[0][1]).toBe('openRecipeCockpit');

        });

    });


    describe('insertDataSetBySelectedDirectory', () => {

        let temporaryWorkspaceRoot: string;
        let datasetFolderPath: string;
        let promptSpy: jest.SpyInstance;
        let getOrgSpy: jest.SpyInstance;
        let allOrNoneSpy: jest.SpyInstance;
        let showWarningMessageSpy: jest.SpyInstance;

        beforeEach(() => {

            temporaryWorkspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'insert-dataset-'));
            datasetFolderPath = path.join(temporaryWorkspaceRoot, 'treecipe', 'FakeDataSets', 'dataset-2026-09-21T00-00-00');
            fs.mkdirSync(datasetFolderPath, { recursive: true });

            jest.spyOn(VSCodeWorkspaceService, 'getWorkspaceRoot').mockReturnValue(temporaryWorkspaceRoot);
            promptSpy = jest.spyOn(CollectionsApiService, 'promptForDataSetObjectsPathVSCodeQuickItems').mockResolvedValue(undefined);
            // THE ORG PROMPT IS WHERE EACH PATH STOPS, SO WHAT REACHES IT IS WHAT THE REST OF THE INSERT WOULD USE
            getOrgSpy = jest.spyOn(CollectionsApiService, 'getExpectedSalesforceOrgToInsertAgainst').mockResolvedValue(undefined);
            allOrNoneSpy = jest.spyOn(CollectionsApiService, 'promptForAllOrNoneInsertDecision');
            showWarningMessageSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);

        });

        afterEach(() => {
            fs.rmSync(temporaryWorkspaceRoot, { recursive: true, force: true });
        });

        it('given no folder, still shows the folder picker', async () => {

            await new ExtensionCommandService().insertDataSetBySelectedDirectory();

            expect(promptSpy).toHaveBeenCalledTimes(1);
            expect(getOrgSpy).not.toHaveBeenCalled();

        });

        it('given no Treecipe home anywhere, shows the missing-config notice and asks for no org (#853)', async () => {

            promptSpy.mockRestore();
            fs.rmSync(path.join(temporaryWorkspaceRoot, 'treecipe'), { recursive: true });
            jest.spyOn(ConfigurationService, 'getWorkspaceScopedExtensionConfigValue').mockReturnValue(undefined);
            jest.spyOn(ConfigurationService, 'setExtensionConfigValue').mockResolvedValue(true);
            const missingConfigurationSpy = jest.spyOn(ErrorHandlingService, 'handleMissingTreecipeConfigSetup').mockResolvedValue(undefined);

            await new ExtensionCommandService().insertDataSetBySelectedDirectory();

            expect(missingConfigurationSpy).toHaveBeenCalledWith(expect.any(Error), 'insertDataSetBySelectedDirectory');
            expect(getOrgSpy).not.toHaveBeenCalled();

        });

        it('given a data set folder in the workspace, skips the picker and goes on to the unchanged org prompt', async () => {

            await new ExtensionCommandService().insertDataSetBySelectedDirectory(datasetFolderPath);

            expect(promptSpy).not.toHaveBeenCalled();
            expect(getOrgSpy).toHaveBeenCalledTimes(1);
            expect(allOrNoneSpy).not.toHaveBeenCalled();
            expect(showWarningMessageSpy).not.toHaveBeenCalled();

        });

        it('given an org, asks the unchanged AllOrNone question and reads the pre-selected folder', async () => {

            getOrgSpy.mockResolvedValue({ targetOrgIdentifier: 'devhub', username: 'dev@example.com', alias: 'devhub' });
            allOrNoneSpy.mockResolvedValue(true);
            jest.spyOn(CollectionsApiService, 'getConnectionFromAlias').mockResolvedValue({ query: jest.fn().mockResolvedValue({ records: [{ IsSandbox: true, OrganizationType: 'Enterprise Edition' }] }) } as any);
            const childFoldersSpy = jest.spyOn(CollectionsApiService, 'getDataSetChildDirectoriesNameToFilesMap').mockRejectedValue(new Error('stop here'));
            jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined);

            await new ExtensionCommandService().insertDataSetBySelectedDirectory(datasetFolderPath);

            expect(allOrNoneSpy).toHaveBeenCalledTimes(1);
            expect(childFoldersSpy).toHaveBeenCalledWith(datasetFolderPath);

        });

        it('given a folder that is gone, or outside the workspace, refuses rather than inserting or falling back to the picker', async () => {

            const outsideFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-dataset-'));

            try {

                await new ExtensionCommandService().insertDataSetBySelectedDirectory(path.join(datasetFolderPath, 'missing'));
                await new ExtensionCommandService().insertDataSetBySelectedDirectory(outsideFolderPath);
                await new ExtensionCommandService().insertDataSetBySelectedDirectory(`${datasetFolderPath}/../../../..`);

            } finally {
                fs.rmSync(outsideFolderPath, { recursive: true, force: true });
            }

            expect(showWarningMessageSpy).toHaveBeenCalledTimes(3);
            expect(promptSpy).not.toHaveBeenCalled();
            expect(getOrgSpy).not.toHaveBeenCalled();

        });

        describe('the production guard, checked on the insert\'s own connection', () => {

            const pickedOrgDetail = { targetOrgIdentifier: 'qa', username: 'qa@example.com', alias: 'qa' };
            let connectionQuery: jest.Mock;
            let getConnectionSpy: jest.SpyInstance;
            let recordTypeSpy: jest.SpyInstance;
            let upsertSpy: jest.SpyInstance;
            let insertFolderSpy: jest.SpyInstance;
            let sentOnConnection: string[];

            const answerOrganization = (organizationAnswer: () => Promise<unknown>) => {
                connectionQuery.mockImplementation((soql: string) => {
                    sentOnConnection.push(soql);
                    return organizationAnswer();
                });
            };

            const expectNothingInserted = () => {
                expect(allOrNoneSpy).not.toHaveBeenCalled();
                expect(recordTypeSpy).not.toHaveBeenCalled();
                expect(upsertSpy).not.toHaveBeenCalled();
                expect(insertFolderSpy).not.toHaveBeenCalled();
                expect(fs.existsSync(path.join(datasetFolderPath, 'InsertAttempts'))).toBe(false);
            };

            beforeEach(() => {

                sentOnConnection = [];
                connectionQuery = jest.fn();
                getOrgSpy.mockResolvedValue(pickedOrgDetail);
                allOrNoneSpy.mockResolvedValue(false);
                getConnectionSpy = jest.spyOn(SalesforceOrgService, 'getConnection').mockResolvedValue({ query: connectionQuery } as any);
                jest.spyOn(CollectionsApiService, 'getDataSetChildDirectoriesNameToFilesMap').mockResolvedValue({});
                jest.spyOn(CollectionsApiService, 'getTreecipeObjectsWrapperDetailByDataSetDirectoriesToFilesMap').mockResolvedValue({ ObjectToObjectInfoMap: { Account: {} } } as any);
                recordTypeSpy = jest.spyOn(RecordTypeService, 'getRecordTypeIdsByConnection').mockImplementation(async () => {
                    sentOnConnection.push('record types');
                    return {} as any;
                });
                upsertSpy = jest.spyOn(CollectionsApiService, 'upsertDataSetToSelectedOrg').mockResolvedValue(undefined);
                // THE ONE SHARED INSERT (#255), CALLED THROUGH TO THE SPIES ABOVE
                insertFolderSpy = jest.spyOn(CollectionsApiService, 'insertDataSetFolderIntoOrg');

            });

            it.each([
                ['a sandbox', { IsSandbox: true, OrganizationType: 'Unlimited Edition' }],
                ['a scratch org', { IsSandbox: true, OrganizationType: 'Developer Edition' }],
                ['a Developer Edition org', { IsSandbox: false, OrganizationType: 'Developer Edition' }]
            ])('inserts into %s as before, asking the org first on the one connection the insert uses', async (_orgKind, organizationRow) => {

                answerOrganization(async () => ({ totalSize: 1, records: [organizationRow] }));

                await new ExtensionCommandService().insertDataSetBySelectedDirectory(datasetFolderPath);

                expect(getConnectionSpy).toHaveBeenCalledTimes(1);
                expect(getConnectionSpy).toHaveBeenCalledWith('qa@example.com');
                expect(sentOnConnection).toEqual([ORG_ORGANIZATION_QUERY, 'record types']);
                const insertConnection = await getConnectionSpy.mock.results[0].value;
                expect(recordTypeSpy.mock.calls[0][0]).toBe(insertConnection);
                expect(upsertSpy.mock.calls[0][3]).toBe(insertConnection);
                expect(insertFolderSpy).toHaveBeenCalledTimes(1);
                expect(insertFolderSpy).toHaveBeenCalledWith(datasetFolderPath, insertConnection, false, { orgUsername: 'qa@example.com', orgAlias: 'qa' });
                expect(allOrNoneSpy).toHaveBeenCalledTimes(1);
                expect(showWarningMessageSpy).not.toHaveBeenCalled();

            });

            it.each([
                ['Enterprise Edition'],
                ['Unlimited Edition'],
                ['Professional Edition'],
                [''],
                ['developer edition'],
                [' Developer Edition'],
                ['Developer Edition ']
            ])('refuses a production org answering OrganizationType "%s", naming the org and its type', async (organizationType) => {

                answerOrganization(async () => ({ totalSize: 1, records: [{ IsSandbox: false, OrganizationType: organizationType }] }));

                await new ExtensionCommandService().insertDataSetBySelectedDirectory(datasetFolderPath);

                expectNothingInserted();
                expect(sentOnConnection).toEqual([ORG_ORGANIZATION_QUERY]);
                expect(showWarningMessageSpy).toHaveBeenCalledTimes(1);
                const shownText: string = showWarningMessageSpy.mock.calls[0][0];
                expect(shownText).toContain('qa (qa@example.com)');
                expect(shownText).toContain(RecipeYamlScalar.escapeForNotification(SalesforceOrgService.buildOrgTypeLabel({ isSandbox: false, organizationType: organizationType })));

            });

            it.each([
                ['the Organization query throws', async () => { throw new Error('INVALID_SESSION_ID'); }],
                ['it returns no rows', async () => ({ totalSize: 0, records: [] })],
                ['it returns two rows', async () => ({ totalSize: 2, records: [{ IsSandbox: true, OrganizationType: 'x' }, { IsSandbox: true, OrganizationType: 'x' }] })],
                ['IsSandbox is not a boolean', async () => ({ totalSize: 1, records: [{ IsSandbox: 'true', OrganizationType: 'Developer Edition' }] })],
                ['OrganizationType is not a string', async () => ({ totalSize: 1, records: [{ IsSandbox: true, OrganizationType: 7 }] })]
            ])('refuses with "type unknown" when %s', async (_unhappyPath, organizationAnswer) => {

                answerOrganization(organizationAnswer);

                await new ExtensionCommandService().insertDataSetBySelectedDirectory(datasetFolderPath);

                expectNothingInserted();
                expect(showWarningMessageSpy).toHaveBeenCalledTimes(1);
                expect(showWarningMessageSpy.mock.calls[0][0]).toContain(`(${ORG_TYPE_UNKNOWN_LABEL})`);

            });

            it('refuses the same way when the folder came from the folder picker', async () => {

                promptSpy.mockResolvedValue({ label: 'dataset', detail: datasetFolderPath });
                answerOrganization(async () => ({ totalSize: 1, records: [{ IsSandbox: false, OrganizationType: 'Enterprise Edition' }] }));

                await new ExtensionCommandService().insertDataSetBySelectedDirectory();

                expect(promptSpy).toHaveBeenCalledTimes(1);
                expectNothingInserted();
                expect(showWarningMessageSpy).toHaveBeenCalledTimes(1);

            });

            it('escapes the org\'s alias and username in the warning, and names the username alone when there is no alias', async () => {

                const hostileAlias = '[x](command:git.push)';
                getOrgSpy.mockResolvedValue({ targetOrgIdentifier: hostileAlias, username: 'qa@example.com', alias: hostileAlias });
                answerOrganization(async () => ({ totalSize: 1, records: [{ IsSandbox: false, OrganizationType: 'Enterprise Edition' }] }));

                await new ExtensionCommandService().insertDataSetBySelectedDirectory(datasetFolderPath);

                const shownText: string = showWarningMessageSpy.mock.calls[0][0];
                expect(shownText).not.toContain(hostileAlias);
                expect(shownText).toContain(RecipeYamlScalar.escapeForNotification(hostileAlias));

                expect(ExtensionCommandService.buildRefusedInsertOrgMessage({ targetOrgIdentifier: 'p@example.com', username: 'p@example.com' }, undefined))
                    .toContain(`p@example.com (${ORG_TYPE_UNKNOWN_LABEL})`);

            });

            it('inserts through CollectionsApiService.insertDataSetFolderIntoOrg, the one insert the Recipe Cockpit uses too, with the AllOrNone answer', async () => {

                answerOrganization(async () => ({ totalSize: 1, records: [{ IsSandbox: true, OrganizationType: 'Unlimited Edition' }] }));
                allOrNoneSpy.mockResolvedValue(true);
                insertFolderSpy.mockResolvedValue({ outcome: 'completed', resultsFilePath: '/results.json', savedRecordCount: 1, failedRecordCount: 0 });

                await new ExtensionCommandService().insertDataSetBySelectedDirectory(datasetFolderPath);

                const insertConnection = await getConnectionSpy.mock.results[0].value;
                expect(insertFolderSpy).toHaveBeenCalledWith(datasetFolderPath, insertConnection, true, { orgUsername: 'qa@example.com', orgAlias: 'qa' });
                // THE SHARED INSERT WAS STUBBED, SO NOTHING OF THE OLD INLINE SEQUENCE RAN BESIDE IT
                expect(recordTypeSpy).not.toHaveBeenCalled();
                expect(upsertSpy).not.toHaveBeenCalled();

            });

            it('inserts nothing when the AllOrNone question is dismissed', async () => {

                answerOrganization(async () => ({ totalSize: 1, records: [{ IsSandbox: true, OrganizationType: 'Unlimited Edition' }] }));
                allOrNoneSpy.mockResolvedValue(undefined);

                await new ExtensionCommandService().insertDataSetBySelectedDirectory(datasetFolderPath);

                expect(insertFolderSpy).not.toHaveBeenCalled();

            });

            it('says in the org picker that production orgs are refused', async () => {

                getOrgSpy.mockRestore();
                const pickerSpy = jest.spyOn(SalesforceOrgService, 'promptForAuthorizedOrg').mockResolvedValue(pickedOrgDetail);

                expect(await CollectionsApiService.getExpectedSalesforceOrgToInsertAgainst()).toEqual(pickedOrgDetail);
                expect(pickerSpy).toHaveBeenCalledWith(INSERT_DATA_SET_ORG_PICKER_PLACEHOLDER);
                expect(INSERT_DATA_SET_ORG_PICKER_PLACEHOLDER).toContain('production orgs are refused');

            });

        });

    });
});
