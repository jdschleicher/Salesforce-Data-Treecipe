import { ConfigurationService, TreecipeConfigDetail } from "../ConfigurationService/ConfigurationService";
import { RecordTypeSelectionConfiguration } from '../RecordTypeSelectionService/RecordTypeSelectionConfiguration';
import { RecipeFakerServiceFactory } from '../FakerRecipeProcessor/RecipeFakerServiceFactory';
import { DirectoryProcessor, IGeneratedRecipeRun, IRecipeGenerationProgress, RecipeGenerationCancelledError } from "../DirectoryProcessingService/DirectoryProcessor";
import { ErrorHandlingService } from "../ErrorHandlingService/ErrorHandlingService";
import { ObjectInfoWrapper } from "../ObjectInfoWrapper/ObjectInfoWrapper";
import { VSCodeWorkspaceService, ICreatedFileNotificationAction } from "../VSCodeWorkspace/VSCodeWorkspaceService";
import { CollectionsApiService } from "../CollectionsApiService/CollectionsApiService";
import { RecordTypeService } from "../RecordTypeService/RecordTypeService";
import { RecordTypeSelection } from "../RecordTypeService/RecordTypeSelection";
import { CHANGE_RECORD_TYPES_ACTION_LABEL, SavedRecordTypeSelection } from "../RecordTypeSelectionService/SavedRecordTypeSelection";
import { IFakerRecipeProcessor } from "../FakerRecipeProcessor/IFakerRecipeProcessor";
import { FakerJSRecipeProcessor } from "../FakerRecipeProcessor/FakerJSRecipeProcessor/FakerJSRecipeProcessor";
import { RecipeAliasExpansion } from "../FakerRecipeProcessor/RecipeAliasExpansion";
import { GlobalValueSetSingleton } from "../GlobalValueSetSingleton/GlobalValueSetSingleton";
import { DatasetSourceService, IDatasetSourceFieldConstraint } from "../DatasetSourceService/DatasetSourceService";
import { SfdxProjectService } from "../SfdxProjectService/SfdxProjectService";
import { RECIPE_COCKPIT_RUN_ARTIFACTS_FOLDER_NAME, RecipeCockpitRunArtifacts } from '../RunArtifacts/RecipeCockpitRunArtifacts';
import { SalesforceApiName } from "../SalesforceApiName/SalesforceApiName";
import { RecipeYamlScalar } from "../RecipeYamlScalar/RecipeYamlScalar";
import { RecipeCockpitRecipeWriter } from "../RecipeWriter/RecipeCockpitRecipeWriter";
import { PicklistDependencyTestService, ISpecsChangePlan, IPlannedSpecsFile, IPicklistDependencySpecDetail, IPicklistDependencySkippedField, IPicklistDependencyGenerationProgress, IPicklistDependencyGenerationSummaryDetail } from "../PicklistDependencyTestService/PicklistDependencyTestService";
import { PicklistDependencyCheckService, PicklistDependencyDeployReason, PicklistDependencyTestRunCancelledError } from "../PicklistDependencyCheckService/PicklistDependencyCheckService";
import { IAuthenticatedOrgDetail } from "../SalesforceCli/SalesforceCli";
import {
    PicklistDependencyExplorerService,
    IPicklistDependencyExplorerViewModel,
    IPicklistDependencyExplorerRenderMessage,
    IPicklistDependencyExplorerLoadPhaseMessage,
    IPicklistDependencyExplorerLoadFailedMessage,
    PicklistDependencyExplorerHostMessage,
    PICKLIST_DEPENDENCY_EXPLORER_LOAD_PHASES
} from "../PicklistDependencyExplorerService/PicklistDependencyExplorerService";
import { PicklistDependencyManifestService } from "../PicklistDependencyManifestService/PicklistDependencyManifestService";
import { PicklistDependencyMetadataWriterService } from "../PicklistDependencyMetadataWriterService/PicklistDependencyMetadataWriterService";
import {
    RecipeCockpitService,
    RECIPE_COCKPIT_ISSUES_URL,
    RECIPE_COCKPIT_PREVIEW_WARNING_MESSAGE,
    RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL,
    ENABLE_RECIPE_COCKPIT_ACTION_LABEL,
    VIEW_RECIPE_COCKPIT_ISSUES_ACTION_LABEL
} from '../RecipeCockpitService/RecipeCockpitService';
import { IRecipeCockpitWorkspaceState } from '../RecipeCockpitService/RecipeCockpitViewModel';

import { SalesforceOrgService, IOrgTypeDetail } from '../SalesforceOrgService/SalesforceOrgService';
import { TreecipeSideBarService } from '../TreecipeSideBarService/TreecipeSideBarService';
import { RunFakerConfirmation } from '../RunFakerConfirmation/RunFakerConfirmation';

import * as fs from 'fs';
import * as os from 'os';
import * as yaml from 'js-yaml';
import * as vscode from 'vscode';
import path = require("path");
import { RecipeCockpitPanelPlace } from '../RecipeCockpitService/RecipeCockpitPanelPlace';

export const RECORD_TYPE_OPTIONS_TODO_MARKER = '### TODO: -- RecordType Options --';
const RECIPE_EXPRESSION_OPENING = '${{';

export const FILTERED_RECIPE_FILE_PREFIX = 'filteredRecipe-';

/*
    What the Recipe Cockpit hands Run Faker for a tree with excluded objects (#219) or unticked
    fields (#220), or with record counts (#255) or fixed values (#262) the reader set: the filtered
    copy the host built from the tree's recipe, what it leaves out and the counts, values and
    faker constraints (#323) it carries, and the fields whose validation rules it switched off
    (#325). The recipe file itself is never written; the copy is what the processor runs and what
    the data set keeps. At least one object or field is left out, or one count, value, constraint
    or switched-off rule set, or there would be no copy.

    recordTypeSelection (#623) says the copy was built again from the object metadata for the record
    types ticked in the cockpit: object api name -> developer names, and empty when every object is
    back at its default. Such a copy is one even with nothing left out or set.
*/
export interface IRunFakerFilteredRecipe {
    recipeText: string;
    excludedObjectApiNames: string[];
    excludedFieldApiNamesByObject?: Record<string, string[]>;
    objectCountsByObject?: Record<string, number>;
    fixedValuesByObject?: Record<string, Record<string, string>>;
    constraintsByObject?: Record<string, Record<string, IDatasetSourceFieldConstraint>>;
    validationRulesOffByObject?: Record<string, string[]>;
    recordTypeSelection?: Record<string, string[]>;
}
/*
    isConfirmed is set by the Recipe Cockpit's tree insert (#255), whose own host modal already named
    what is generated and where it goes: the "Generate Data" question is not asked a second time.
    It is honoured only with a recipe path, and readRunFakerOptions sets it only for a one-time
    token RunFakerConfirmation issued -- never for anything a caller can write into the arguments.
*/
export interface IRunFakerOptions {
    isConfirmed?: true;
}
export const MAXIMUM_LISTED_BARE_RECORD_TYPE_VARIANT_LINES = 20;

// SHARED WITH THE TESTS SO THE BUTTON LABEL CANNOT DRIFT FROM WHAT IS ASSERTED
export const SAVED_RECORD_TYPE_SELECTION_USED_MESSAGE = 'It used the record types saved in treecipe.config.json.';
export const RUN_AGAINST_ORG_ACTION_LABEL = 'Deploy and Run Against Org';

// SHARED WITH THE TESTS SO THE PANEL'S VIEW TYPE CANNOT DRIFT FROM WHAT IS ASSERTED
export const PICKLIST_DEPENDENCY_EXPLORER_VIEW_TYPE = 'treecipe.picklistDependencyExplorer';

// SHARED WITH THE TESTS SO THE OPT IN LABEL CANNOT DRIFT FROM WHAT IS ASSERTED
export const PREVIEW_FROM_METADATA_ACTION_LABEL = 'Preview from metadata (not generated)';

// SHARED WITH THE TESTS SO THESE LABELS CANNOT DRIFT FROM WHAT IS ASSERTED
export const UPDATE_METADATA_ACTION_LABEL = 'Update Metadata';
export const DEPLOY_UPDATED_METADATA_ACTION_LABEL = 'Deploy to Org';
export const VIEW_GENERATION_WARNING_DETAILS_ACTION_LABEL = 'View Details';

// SHARED WITH THE TESTS SO THESE LABELS CANNOT DRIFT FROM WHAT IS ASSERTED
export const VIEW_GENERATION_SUMMARY_ACTION_LABEL = 'View Summary';
export const OPEN_PICKLIST_DEPENDENCY_EXPLORER_ACTION_LABEL = 'Open Explorer';

// THE COMPLETION NOTIFICATIONS OF Initiate Configuration File AND Generate Treecipe (#206)
export const REVEAL_IN_EXPLORER_ACTION_LABEL = 'Reveal in Explorer';
export const OPEN_CONFIGURATION_FILE_ACTION_LABEL = 'Open Configuration File';
export const OPEN_RECIPE_ACTION_LABEL = 'Open Recipe';
export const GENERATE_TREECIPE_PROGRESS_TITLE = 'Generate Treecipe';
export const GENERATE_TREECIPE_CANCELLED_MESSAGE = 'Generate Treecipe was cancelled. No recipe files were written.';

/*
    Everything the explorer webview can post back, as ONE shape with every field optional.

    Typed here rather than inline so each handler below states which fields its command requires and
    the compiler holds it to them. Nothing in this shape is trusted: every value is checked against
    an allow-list built from the rendered model before it reaches the file system or the clipboard.
*/
interface IPicklistDependencyExplorerPanelMessage {
    command?: string;
    sourceFilePath?: string;
    combinationKey?: string;
    // renderFailed ONLY -- what the panel threw, which no other channel can carry
    message?: string;
    stack?: string;
    /*
        "render" means the model could not be DRAWN and nothing usable is on screen. "runtime" means
        a handler threw after a successful draw -- a lazy expand, a filter keystroke -- with the rows
        still in front of the reader. Only the first invalidates the panel.
    */
    phase?: string;
}

interface IPicklistDependencyGenerationResult {
    classesDirectoryPath: string;
    specsClassFilePath: string;
    specCount: number;
    /*
        ONE line. The document below is what carries the run in full -- this is what a toast can show
        without truncating, and what the end to end command appends its own question to.
    */
    generationSummary: string;
    /*
        Undefined when the document could not be written, which is a report failing rather than the
        run failing. Every caller treats it as "there is nothing to open", never as an error.
    */
    generationSummaryFilePath?: string;
    manifestFilePath: string;
    /*
        Carried out of generation rather than reported inside it, so the command can fold the skips
        into the SAME message that announces what was generated.
    */
    skippedFields: IPicklistDependencySkippedField[];
}

export class ExtensionCommandService {
    
    // RESOLVES TO THE CONFIG FILE IT WROTE, OR undefined -- MISSING-CONFIG RECOVERY RE-RUNS THE ORIGINAL COMMAND ONLY ON A PATH (#101)
    async initiateTreecipeConfigurationSetup(): Promise<string | undefined> {

        try {

            const configurationFilePath = await ConfigurationService.createTreecipeJSONConfigurationFile();
            if ( configurationFilePath ) {
                // SO THE SIDE BAR SWAPS ITS INITIATE CONFIGURATION WELCOME FOR THE COMMAND LIST WITHOUT A RELOAD
                void TreecipeSideBarService.refresh();
                this.showConfigurationCreatedNotification(configurationFilePath);
            }
            return configurationFilePath;

        } catch(error) {

            const commandName = 'initiateTreecipeConfigurationSetup';
            ErrorHandlingService.handleCapturedError(error, commandName);
            return undefined;

        }

    }

    /*
        The palette passes nothing and gets the recipe picker. The Recipe Cockpit's Run Faker passes
        the recipe file of the tree it was clicked on -- but the command is callable by id, so a
        path is held to what the picker could have offered before anything reads it.
    */
    /*
        Resolves to the data set folder it wrote, or undefined when it wrote none -- refused, cancelled
        at its modal, or failed -- so the cockpit's tree insert can insert exactly what was generated.
    */
    async runFakerGenerationByRecipeFile(recipeFilePath?: string, filteredRecipe?: IRunFakerFilteredRecipe, runOptions: IRunFakerOptions = {}): Promise<string | undefined> {

        let filteredRecipeDirectoryPath: string | undefined;
        let datasetFolderPath: string | undefined;

        try {

            // THE COMMAND IS CALLABLE BY ID: A FILTERED COPY ONLY EVER RIDES WITH A RECIPE PATH, AND IS TYPE-CHECKED
            if ( filteredRecipe !== undefined && ( recipeFilePath === undefined || !ExtensionCommandService.isRunFakerFilteredRecipe(filteredRecipe) ) ) {
                VSCodeWorkspaceService.showWarningMessage('Run Faker was handed a filtered recipe it could not use, so nothing was generated.');
                return;
            }
            
            const expectedGeneratedRecipesFolderPath = ConfigurationService.getGeneratedRecipesFolderPath();
            let recipeFullFileNamePath: string;

            if ( recipeFilePath === undefined ) {

                const vsCodeQuickPickItemPromptLabel = 'Select recipe file to process';
                const selectedRecipeFilePathNameQuickPickItem:vscode.QuickPickItem  = await VSCodeWorkspaceService.promptForDirectoryToGenerateQuickItemsForFileSelection(expectedGeneratedRecipesFolderPath, vsCodeQuickPickItemPromptLabel, ConfigurationService.getSelectedDataFakerServiceConfig());
                if (!selectedRecipeFilePathNameQuickPickItem) {
                    return;
                }
                recipeFullFileNamePath = selectedRecipeFilePathNameQuickPickItem.detail;

            } else {

                const recipeFilePathRefusal = ExtensionCommandService.findRecipeFilePathRefusal(
                    recipeFilePath,
                    path.join(VSCodeWorkspaceService.getWorkspaceRoot(), expectedGeneratedRecipesFolderPath),
                    VSCodeWorkspaceService.getWorkspaceRoot(),
                    ConfigurationService.getSelectedDataFakerServiceConfig()
                );

                if ( recipeFilePathRefusal ) {
                    VSCodeWorkspaceService.showWarningMessage(recipeFilePathRefusal);
                    return;
                }

                // THE PATH THE CHECKS RAN ON, NOT THE STRING THE CALLER PASSED
                recipeFullFileNamePath = path.resolve(recipeFilePath);

            }

            const recipeYamlContent = fs.readFileSync(recipeFullFileNamePath, 'utf8');
            let parsedRecipeYaml: any[];
            try {
                parsedRecipeYaml = yaml.load(recipeYamlContent) as any[];
            } catch (recipeLoadError) {
                if ( !(recipeLoadError instanceof yaml.YAMLException) ) {
                    throw recipeLoadError;
                }
                await ExtensionCommandService.showRecipeLoadFailure(recipeFullFileNamePath, recipeYamlContent, recipeLoadError);
                return;
            }

            if ( ExtensionCommandService.isRefusedForItsAliases(recipeFullFileNamePath, parsedRecipeYaml, recipeYamlContent) ) {
                return;
            }

            // THE RECIPE LOADED, SO A COPY THAT DOES NOT IS THE COCKPIT'S FAULT, NOT A LINE FOR THE READER TO FIX
            let generationRecipeFilePath = recipeFullFileNamePath;
            if ( filteredRecipe ) {
                parsedRecipeYaml = yaml.load(filteredRecipe.recipeText) as any[];
                if ( ExtensionCommandService.isRefusedForItsAliases(recipeFullFileNamePath, parsedRecipeYaml, filteredRecipe.recipeText) ) {
                    return;
                }
                filteredRecipeDirectoryPath = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-filtered-recipe-'));
                generationRecipeFilePath = path.join(filteredRecipeDirectoryPath, `${FILTERED_RECIPE_FILE_PREFIX}${path.basename(recipeFullFileNamePath)}`);
                fs.writeFileSync(generationRecipeFilePath, filteredRecipe.recipeText, { encoding: 'utf8', flag: 'wx' });
            }

            if ( runOptions.isConfirmed !== true || recipeFilePath === undefined ) {

                const dataStructureSummary = FakerJSRecipeProcessor.buildRecipeDataStructureSummary(parsedRecipeYaml);

                const confirmed = await vscode.window.showInformationMessage(
                    dataStructureSummary,
                    { modal: true },
                    'Generate Data'
                );

                if (confirmed !== 'Generate Data') {
                    return;
                }

            }

            const generatedRecipesFolderFullPath = path.join(VSCodeWorkspaceService.getWorkspaceRoot(), expectedGeneratedRecipesFolderPath);
            const recipeSourceNames = DatasetSourceService.resolveRecipeSourceNames(generatedRecipesFolderFullPath, recipeFullFileNamePath);

            let fakerRecipeProcessor:IFakerRecipeProcessor = RecipeFakerServiceFactory.getFakerRecipeProcessorByExtensionConfigSelection();

            const fakerJsonResult:string = await fakerRecipeProcessor.generateFakeDataBySelectedRecipeFile(generationRecipeFilePath) as string;

            const isoDateTimestamp = VSCodeWorkspaceService.getNowIsoDateTimestamp();
            const uniqueTimeStampedFakeDataSetsFolderName = VSCodeWorkspaceService.createFakeDatasetsTimeStampedFolderName(isoDateTimestamp, ConfigurationService.getSelectedDataFakerServiceConfig());
            const fullPathToUniqueTimeStampedFakeDataSetsFolder = VSCodeWorkspaceService.createUniqueTimeStampedFakeDataSetsFolderName(uniqueTimeStampedFakeDataSetsFolderName, ConfigurationService.getFakeDataSetsFolderPath());

            const mappedSObjectApiToRecords = fakerRecipeProcessor.transformFakerJsonDataToCollectionApiFormattedFilesBySObject(fakerJsonResult);

            const directoryToStoreCollectionDatasetFiles = ConfigurationService.getDatasetFilesForCollectionsApiFolderName();
            const fullPathToStoreDatasetFiles = `${fullPathToUniqueTimeStampedFakeDataSetsFolder}/${directoryToStoreCollectionDatasetFiles}`;
            fs.mkdirSync(fullPathToStoreDatasetFiles);

            mappedSObjectApiToRecords.forEach((collectionsApiContent, sobjectApiName) => {
                CollectionsApiService.createCollectionsApiFile(
                    sobjectApiName, 
                    collectionsApiContent, 
                    fullPathToStoreDatasetFiles
                );
            });
            
            const baseArtifactsFoldername = ConfigurationService.getBaseArtifactsFolderName();
            const fullPathToBaseArtifactsFolder = `${fullPathToUniqueTimeStampedFakeDataSetsFolder}/${baseArtifactsFoldername}`;
            fs.mkdirSync(fullPathToBaseArtifactsFolder);
            fs.copyFileSync(recipeFullFileNamePath, `${fullPathToBaseArtifactsFolder}/originalRecipe-${path.basename(recipeFullFileNamePath)}`);
            if ( generationRecipeFilePath !== recipeFullFileNamePath ) {
                // NEVER OVER A FILE ALREADY THERE: THE COPY IS WHAT THE DATA SET WAS GENERATED FROM
                fs.copyFileSync(generationRecipeFilePath, path.join(fullPathToBaseArtifactsFolder, path.basename(generationRecipeFilePath)), fs.constants.COPYFILE_EXCL);
            }

            /* 
                The below lines get the timestamped parent recipe folder 
                in order to traverse through and get all other artifacts files to use in
                data generation and inserts commands
                
                Since recipe files are now in subdirectories (e.g., GeneratedRecipes/RelationshipTree1/recipe.yaml),
                we need to go up one level from the recipe's immediate parent to find the treecipe wrapper
            */
            const selectedRecipeParentDirectory = path.dirname(recipeFullFileNamePath);
            if ( path.basename(selectedRecipeParentDirectory) !== "GeneratedRecipes" ) {
                // Go up one directory level to find the treecipe wrapper file
                const directoryToSearchForWrapper = path.join(selectedRecipeParentDirectory, '..');
                const filesWithinSelecteRecipeFolder = fs.readdirSync(directoryToSearchForWrapper, { withFileTypes: true });
                const expectedObjectsInfoWrapperNamePrefix = ConfigurationService.getTreecipeObjectsWrapperName();
                const matchingTreecipeObjectsWrapperFile = filesWithinSelecteRecipeFolder.find(file => 
                    file.isFile() && file.name.startsWith(expectedObjectsInfoWrapperNamePrefix)
                );
    
                if ( matchingTreecipeObjectsWrapperFile ) {
                    const fullTreecipeObjectsWrapperPath = path.join(directoryToSearchForWrapper, matchingTreecipeObjectsWrapperFile.name);
                    fs.copyFileSync(fullTreecipeObjectsWrapperPath, `${fullPathToBaseArtifactsFolder}/originalTreecipeWrapper-${matchingTreecipeObjectsWrapperFile.name}`);
                } else {
                    throw new Error('Selected directory doesnt have an expected OriginalTreecipeWrapper file');
                }
            }

            // LAST, so a run that failed above leaves no source file claiming a complete data set
            const datasetSource = DatasetSourceService.buildDatasetSource(
                recipeSourceNames,
                ConfigurationService.getSelectedDataFakerServiceConfig() === 'faker-js' ? 'faker-js' : 'snowfakery',
                new Date().toISOString(),
                DatasetSourceService.countRecordsByObject(mappedSObjectApiToRecords),
                filteredRecipe?.excludedObjectApiNames ?? [],
                filteredRecipe?.excludedFieldApiNamesByObject ?? {},
                filteredRecipe?.objectCountsByObject ?? {},
                filteredRecipe?.fixedValuesByObject ?? {},
                filteredRecipe?.constraintsByObject ?? {},
                filteredRecipe?.validationRulesOffByObject ?? {},
                Object.fromEntries(RecipeCockpitRecipeWriter.listChosenRecordTypesByObject(filteredRecipe?.recipeText ?? fs.readFileSync(generationRecipeFilePath, 'utf8')))
            );
            DatasetSourceService.writeDatasetSourceFile(fullPathToBaseArtifactsFolder, datasetSource);
            datasetFolderPath = fullPathToUniqueTimeStampedFakeDataSetsFolder;
       

        } catch(error) {

            const commandName = 'runFakerGenerationByRecipeFile';
            ErrorHandlingService.handleCapturedError(error, commandName);

        } finally {

            if ( filteredRecipeDirectoryPath ) {
                fs.rmSync(filteredRecipeDirectoryPath, { recursive: true, force: true });
            }

        }

        return datasetFolderPath;

    }

    // THE COMMAND IS CALLABLE BY ID: ONLY A { confirmationToken } THE HOST ISSUED, AND ONCE, EVER SKIPS THE MODAL
    static readRunFakerOptions(candidate: unknown): IRunFakerOptions {

        return typeof candidate === 'object' && candidate !== null && RunFakerConfirmation.spend(( candidate as { confirmationToken?: unknown } ).confirmationToken)
            ? { isConfirmed: true }
            : {};

    }

    static isRunFakerFilteredRecipe(candidate: unknown): candidate is IRunFakerFilteredRecipe {

        if ( typeof candidate !== 'object' || candidate === null || Array.isArray(candidate) ) {
            return false;
        }

        const { recipeText, excludedObjectApiNames, excludedFieldApiNamesByObject, objectCountsByObject, fixedValuesByObject, constraintsByObject, validationRulesOffByObject, recordTypeSelection } = candidate as Record<string, unknown>;

        const isFieldListMap = (fieldListMap: unknown) => fieldListMap === undefined || (
            typeof fieldListMap === 'object'
            && fieldListMap !== null
            && !Array.isArray(fieldListMap)
            && Object.entries(fieldListMap).every(([objectApiName, fieldApiNames]) => (
                SalesforceApiName.isOccurrenceKey(objectApiName)
                && Array.isArray(fieldApiNames)
                && fieldApiNames.every(fieldApiName => SalesforceApiName.isApiName(fieldApiName))
            ))
        );
        const countListedFields = (fieldListMap: unknown) => ( isFieldListMap(fieldListMap) && fieldListMap
            ? Object.values(fieldListMap as Record<string, string[]>).reduce((fieldCount, fieldApiNames) => fieldCount + fieldApiNames.length, 0)
            : 0 );
        const isFieldMap = isFieldListMap(excludedFieldApiNamesByObject);
        const excludedFieldCount = countListedFields(excludedFieldApiNamesByObject);
        const isValidationRulesOffMap = isFieldListMap(validationRulesOffByObject);
        const validationRulesOffCount = countListedFields(validationRulesOffByObject);
        const isCountMap = objectCountsByObject === undefined || (
            typeof objectCountsByObject === 'object'
            && objectCountsByObject !== null
            && !Array.isArray(objectCountsByObject)
            && Object.entries(objectCountsByObject).every(([objectApiName, objectCount]) => (
                SalesforceApiName.isOccurrenceKey(objectApiName)
                && typeof objectCount === 'number'
                && Number.isSafeInteger(objectCount)
                && objectCount >= 1
            ))
        );
        const objectCountCount = isCountMap && objectCountsByObject ? Object.keys(objectCountsByObject).length : 0;
        const isFixedValueMap = fixedValuesByObject === undefined || (
            typeof fixedValuesByObject === 'object'
            && fixedValuesByObject !== null
            && !Array.isArray(fixedValuesByObject)
            && Object.entries(fixedValuesByObject).every(([objectApiName, fixedValuesByField]) => (
                SalesforceApiName.isOccurrenceKey(objectApiName)
                && typeof fixedValuesByField === 'object'
                && fixedValuesByField !== null
                && !Array.isArray(fixedValuesByField)
                && Object.entries(fixedValuesByField).every(([fieldApiName, fixedValue]) => SalesforceApiName.isApiName(fieldApiName) && typeof fixedValue === 'string')
            ))
        );
        const fixedValueCount = isFixedValueMap && fixedValuesByObject
            ? Object.values(fixedValuesByObject as Record<string, Record<string, string>>).reduce((valueCount, fixedValuesByField) => valueCount + Object.keys(fixedValuesByField).length, 0)
            : 0;
        const isConstraintMap = constraintsByObject === undefined || (
            typeof constraintsByObject === 'object'
            && constraintsByObject !== null
            && !Array.isArray(constraintsByObject)
            && Object.entries(constraintsByObject).every(([objectApiName, constraintsByField]) => (
                SalesforceApiName.isApiName(objectApiName)
                && typeof constraintsByField === 'object'
                && constraintsByField !== null
                && !Array.isArray(constraintsByField)
                && Object.entries(constraintsByField).every(([fieldApiName, constraint]) => SalesforceApiName.isApiName(fieldApiName) && DatasetSourceService.isFieldConstraint(constraint))
            ))
        );
        const constraintCount = isConstraintMap && constraintsByObject
            ? Object.values(constraintsByObject as Record<string, Record<string, IDatasetSourceFieldConstraint>>).reduce((boundCount, constraintsByField) => boundCount + Object.keys(constraintsByField).length, 0)
            : 0;

        // A COPY BUILT FOR TICKED RECORD TYPES (#623) IS A COPY WHATEVER ELSE IT CARRIES; ITS NAMES ARE API NAMES, WITH NO OCCURRENCE KEY
        const isRecordTypeSelectionMap = recordTypeSelection === undefined || (
            isFieldListMap(recordTypeSelection)
            && Object.keys(recordTypeSelection as Record<string, string[]>).every(objectApiName => SalesforceApiName.isApiName(objectApiName))
        );
        const recordTypeSelectionCount = isRecordTypeSelectionMap && recordTypeSelection !== undefined ? 1 : 0;

        return typeof recipeText === 'string'
                && isRecordTypeSelectionMap
                && Array.isArray(excludedObjectApiNames)
                && excludedObjectApiNames.every(excludedObjectApiName => SalesforceApiName.isApiName(excludedObjectApiName))
                && isFieldMap
                && isCountMap
                && isFixedValueMap
                && isConstraintMap
                && isValidationRulesOffMap
                && excludedObjectApiNames.length + excludedFieldCount + objectCountCount + fixedValueCount + constraintCount + validationRulesOffCount + recordTypeSelectionCount > 0;

    }

    // BEFORE ANYTHING WALKS THE LOADED RECIPE: THE CONFIRMATION'S OWN SUMMARY EXPANDS EVERY ALIAS (#856)
    private static isRefusedForItsAliases(recipeFilePath: string, loadedRecipe: unknown, recipeYamlContent: string): boolean {

        const aliasRefusalReason = RecipeAliasExpansion.findRefusalReason(loadedRecipe, recipeYamlContent);
        if ( !aliasRefusalReason ) {
            return false;
        }
        VSCodeWorkspaceService.showWarningMessage(`Run Faker did not run ${RecipeYamlScalar.escapeForNotification(path.basename(recipeFilePath))}: ${aliasRefusalReason}`);
        return true;

    }

    /*
        A recipe that is not YAML is the reader's to fix by hand, so it is opened at the line to fix
        rather than reported as an extension failure. Nothing is written to the file.
    */
    static async showRecipeLoadFailure(recipeFilePath: string, recipeYamlContent: string, recipeLoadError: yaml.YAMLException) {

        const recipeLines = ExtensionCommandService.splitRecipeLines(recipeYamlContent);
        const bareRecordTypeVariantLineNumbers = ExtensionCommandService.findBareRecordTypeVariantLineNumbersInLines(recipeLines);

        // js-yaml APPENDS A LINE BREAK TO A FILE THAT HAS NONE, SO AN ERROR AT ITS END CAN NAME THE LINE AFTER THE LAST
        const markedLineIndex = recipeLoadError.mark?.line ?? 0;
        const isMarkPastLastLine = markedLineIndex > recipeLines.length - 1;
        const failingLineIndex = isMarkPastLastLine ? recipeLines.length - 1 : markedLineIndex;
        const failingColumnIndex = isMarkPastLastLine
            ? recipeLines[failingLineIndex].length
            : Math.min(recipeLoadError.mark?.column ?? 0, recipeLines[failingLineIndex].length);
        const failingLineNumber = failingLineIndex + 1;
        const failingColumnNumber = failingColumnIndex + 1;

        if ( bareRecordTypeVariantLineNumbers.length > 0 ) {
            const firstBareLineIndex = bareRecordTypeVariantLineNumbers[0] - 1;
            const firstBareLine = recipeLines[firstBareLineIndex];
            await VSCodeWorkspaceService.openFileInEditorAtSelection(
                recipeFilePath,
                firstBareLineIndex,
                firstBareLine.length - firstBareLine.trimStart().length,
                firstBareLine.length
            );
        } else {
            await VSCodeWorkspaceService.openFileInEditorAtSelection(recipeFilePath, failingLineIndex, failingColumnIndex, failingColumnIndex);
        }

        VSCodeWorkspaceService.showWarningMessage(ExtensionCommandService.buildRecipeLoadFailureWarning(
            path.basename(recipeFilePath),
            failingLineNumber,
            failingColumnNumber,
            recipeLoadError.reason ?? recipeLoadError.message,
            bareRecordTypeVariantLineNumbers
        ));

    }

    static buildRecipeLoadFailureWarning(recipeFileName: string,
                                            failingLineNumber: number,
                                            failingColumnNumber: number,
                                            parserReason: string,
                                            bareRecordTypeVariantLineNumbers: number[]): string {

        let warning = `Run Faker could not load ${RecipeYamlScalar.escapeForNotification(recipeFileName)}: `
            + `line ${failingLineNumber}, column ${failingColumnNumber}: ${RecipeYamlScalar.escapeForNotification(parserReason)}.`;

        if ( bareRecordTypeVariantLineNumbers.length === 0 ) {
            return `${warning} The recipe is open at that line. Fix it and run again.`;
        }

        const listedLineNumbers = bareRecordTypeVariantLineNumbers.slice(0, MAXIMUM_LISTED_BARE_RECORD_TYPE_VARIANT_LINES);
        const unlistedLineCount = bareRecordTypeVariantLineNumbers.length - listedLineNumbers.length;
        const lineLabel = bareRecordTypeVariantLineNumbers.length === 1 ? 'Line' : 'Lines';
        warning += ` This recipe was generated before v3.29.1: ${lineLabel} ${listedLineNumbers.join(', ')}`
            + `${unlistedLineCount > 0 ? ` and ${unlistedLineCount} more` : ''}`
            + ` ${bareRecordTypeVariantLineNumbers.length === 1 ? 'is a record type picklist variant' : 'are record type picklist variants'}`
            + ` left uncommented under a "${RECORD_TYPE_OPTIONS_TODO_MARKER}" comment.`
            + ` Put "# " in front of each, or regenerate the recipe with Generate Treecipe, then run again.`;

        return warning;

    }

    /*
        Before v3.29.1 (#153) each record type's picklist and multi-select picklist variant was a
        bare expression on the line under its TODO, which neither YAML parser accepts. The current
        pipeline writes "# " in front of it, and the other lines it puts under such a TODO are
        comments or "- " choice items, so only a line that opens an expression is flagged.
        One based line numbers.
    */
    static findBareRecordTypeVariantLineNumbers(recipeYamlContent: string): number[] {

        return ExtensionCommandService.findBareRecordTypeVariantLineNumbersInLines(ExtensionCommandService.splitRecipeLines(recipeYamlContent));

    }

    // THE LINE BREAKS js-yaml COUNTS, SO A LINE NUMBER HERE IS THE ONE ITS mark NAMES
    static splitRecipeLines(recipeYamlContent: string): string[] {

        return recipeYamlContent.split(/\r\n|\r|\n/);

    }

    static findBareRecordTypeVariantLineNumbersInLines(recipeLines: string[]): number[] {

        const bareLineNumbers: number[] = [];

        recipeLines.forEach((recipeLine, lineIndex) => {
            if ( lineIndex === 0 || !recipeLines[lineIndex - 1].trimStart().startsWith(RECORD_TYPE_OPTIONS_TODO_MARKER) ) {
                return;
            }
            if ( recipeLine.trimStart().startsWith(RECIPE_EXPRESSION_OPENING) ) {
                bareLineNumbers.push(lineIndex + 1);
            }
        });

        return bareLineNumbers;

    }

    /*
        Why a recipe path handed to Run Faker by Recipe will not be run, or undefined when it will.
        Containment is checked before the file is looked at, so a path outside the workspace is
        never read; and a backend mismatch is refused by the rule the picker filters with, since a
        recipe the picker would not offer is one the selected backend cannot run.
    */
    static findRecipeFilePathRefusal(recipeFilePath: string,
                                        generatedRecipesFolderPath: string,
                                        workspaceRoot: string,
                                        selectedFakerService: string): string | undefined {

        const recipeFileName = RecipeYamlScalar.escapeForNotification(path.basename(recipeFilePath));
        const resolvedRecipeFilePath = path.resolve(recipeFilePath);

        if ( path.extname(recipeFilePath) !== '.yml' ) {
            return `"${recipeFileName}" is not a .yml recipe file, so no data was generated.`;
        }

        const isInsideGeneratedRecipes = SfdxProjectService.isPathContainedInWorkspace(resolvedRecipeFilePath, path.resolve(generatedRecipesFolderPath))
                                            && SfdxProjectService.isPathContainedInWorkspace(resolvedRecipeFilePath, path.resolve(workspaceRoot));

        if ( !isInsideGeneratedRecipes ) {
            return `"${recipeFileName}" is not a recipe inside this workspace's GeneratedRecipes folder, so no data was generated.`;
        }

        // A TREE'S RunArtifacts (#470) HOLDS RUN FILES, NEVER A RECIPE
        if ( path.relative(path.resolve(generatedRecipesFolderPath), path.dirname(resolvedRecipeFilePath)).split(path.sep).some(folderName => RecipeCockpitRunArtifacts.isRunArtifactsFolderName(folderName)) ) {
            return `"${recipeFileName}" is a run file in a tree's ${RECIPE_COCKPIT_RUN_ARTIFACTS_FOLDER_NAME} folder, not a recipe, so no data was generated.`;
        }

        if ( !fs.existsSync(resolvedRecipeFilePath) || !fs.statSync(resolvedRecipeFilePath).isFile() ) {
            return `The recipe file "${recipeFileName}" no longer exists, so no data was generated.`;
        }

        const recipeFakerService = VSCodeWorkspaceService.readRecipeFakerService(generatedRecipesFolderPath, resolvedRecipeFilePath);

        if ( recipeFakerService === undefined ) {
            return `"${recipeFileName}" has a file name and folder that disagree on which faker implementation generated it, so no data was generated.`;
        }

        if ( recipeFakerService !== selectedFakerService ) {
            return `This recipe was generated for ${recipeFakerService} — switch with "Select Faker Implementation".`;
        }

        return undefined;

    }

    /*
        The Recipe Cockpit's Generate Treecipe button passes { isCompletionNotificationSuppressed: true }:
        it reloads the run generation wrote, so a toast pointing at the run would pull the reader out
        of the panel. The command is callable by id, so only that exact shape suppresses.
    */
    async generateRecipeFromConfigurationDetail(generateTreecipeOptions?: unknown) {

        try {

            let objectsInfoWrapper = new ObjectInfoWrapper();
            const workspaceRoot = VSCodeWorkspaceService.getWorkspaceRoot();

            if (workspaceRoot) {
            
                const fullPathToObjectsDirectory = ConfigurationService.resolveObjectsDirectoryPath(workspaceRoot);
                
                /* 
                -- initialize globalvaluesets singleton --
                 at this point in the extension commands, where a command is entered to generate a reciipe, we should retrieve the globalvaluesets 
                 as there could be changes that have taken place throughout the vscode instance of the user
                */
                const pathToSalesforceMetadataParentDirectory = ConfigurationService.resolveSalesforceMetadataParentPath(fullPathToObjectsDirectory, workspaceRoot);
                let globalValueSetSingleton = GlobalValueSetSingleton.getInstance();

                /*
                    Awaited: the walk below reads these sets, so starting it first is a race that
                    empties every global-value-set-backed picklist in the generated recipe whenever
                    the read loses.

                    The directory-level notice is suppressed, matching the picklist dependency paths.
                    Most projects have no global value sets and nothing is missing for them, while a
                    field that DOES need one already generates a TODO naming that field exactly --
                    strictly more useful than a toast on every run. Note this notice never actually
                    appeared before: the call returned at its guard without reaching the check.
                */
                const isMissingGlobalValueSetsDirectoryWarningShown = false;
                const objectsTargetUri = vscode.Uri.file(fullPathToObjectsDirectory);
                /*
                    A selection handed to the command wins, "Use defaults"' empty one included; only a
                    run handed none reuses the one saved in treecipe.config.json (#196).
                */
                const savedRecordTypeSelection = ExtensionCommandService.hasRecordTypeSelectionOption(generateTreecipeOptions)
                    ? undefined
                    : RecordTypeSelectionConfiguration.readSavedRecordTypeSelection();
                const recordTypeSelection = savedRecordTypeSelection ?? ExtensionCommandService.readRecordTypeSelection(generateTreecipeOptions);

                const generatedRecipeRun = await this.runWithRecipeGenerationProgress(async (generationProgress) => {

                    generationProgress.report('Reading global value sets…');
                    await globalValueSetSingleton.initialize(pathToSalesforceMetadataParentDirectory, isMissingGlobalValueSetsDirectoryWarningShown);
                    DirectoryProcessor.throwIfCancellationRequested(generationProgress);

                    const directoryProcessor = new DirectoryProcessor();
                    const result = await directoryProcessor.processAllObjectsAndRelationships(objectsTargetUri, generationProgress, recordTypeSelection);
                    DirectoryProcessor.throwIfCancellationRequested(generationProgress);

                    // PAST THIS POINT THE TOKEN IS NOT READ AGAIN -- A RUN FOLDER IS WRITTEN WHOLE OR NOT AT ALL
                    generationProgress.report('Writing recipe files… (cannot be cancelled)');
                    return await directoryProcessor.createRecipeFilesInSubdirectory(result, workspaceRoot);

                });

                if ( savedRecordTypeSelection ) {
                    ExtensionCommandService.warnOfSavedRecordTypeSelectionReport(savedRecordTypeSelection);
                }

                if ( !ExtensionCommandService.isCompletionNotificationSuppressed(generateTreecipeOptions) ) {
                    this.showRecipeRunGeneratedNotification(generatedRecipeRun, workspaceRoot, savedRecordTypeSelection?.isAnyEntryApplied() === true);
                }


            } else {
                throw new Error('There doesn\'t seem to be any folders or a workspace in this VSCode Window.');
            }

          

        } catch (error) {

            if ( error instanceof RecipeGenerationCancelledError ) {
                void vscode.window.showInformationMessage(GENERATE_TREECIPE_CANCELLED_MESSAGE);
                return;
            }

            const commandName = 'generateRecipeFromConfigurationDetail';
            ErrorHandlingService.handleCapturedError(error, commandName);
            
        }
      
    }

    /*
        The record types to generate (#193), as { recordTypeSelection: { <Object>: [<DeveloperName>, …] } }.
        The command is callable by id, so the shape is checked rather than trusted, and every name is
        still matched against the object's own writable record types before it reaches a recipe.
    */
    static readRecordTypeSelection(generateTreecipeOptions: unknown): RecordTypeSelection | undefined {

        if ( typeof generateTreecipeOptions !== 'object' || generateTreecipeOptions === null ) {
            return undefined;
        }
        return RecordTypeSelection.fromUnknown((generateTreecipeOptions as { recordTypeSelection?: unknown }).recordTypeSelection);

    }

    // THE KEY'S PRESENCE, NOT ITS VALIDITY: A SELECTION THAT FAILS ITS CHECK GENERATES THE DEFAULTS, AS IT ALWAYS HAS, RATHER THAN SOMETHING SAVED
    static hasRecordTypeSelectionOption(generateTreecipeOptions: unknown): boolean {

        return typeof generateTreecipeOptions === 'object'
                && generateTreecipeOptions !== null
                && Object.prototype.hasOwnProperty.call(generateTreecipeOptions, 'recordTypeSelection');

    }

    /*
        What the walk found out about a saved selection: a dropped entry, a saved object the metadata
        no longer has, or a record type added since it was saved. One warning, shown once per
        session, whose button opens the Record types tab on the object to review.
    */
    static warnOfSavedRecordTypeSelectionReport(savedRecordTypeSelection: SavedRecordTypeSelection): void {

        const report = savedRecordTypeSelection.buildReport();
        const warning = RecordTypeSelectionConfiguration.showRecordTypeSelectionWarningOnce(
            SavedRecordTypeSelection.buildReportWarning(report),
            [CHANGE_RECORD_TYPES_ACTION_LABEL]
        );

        void Promise.resolve(warning).then((selectedLabel) => {
            if ( selectedLabel === CHANGE_RECORD_TYPES_ACTION_LABEL ) {
                return ExtensionCommandService.openRecordTypesTab(SavedRecordTypeSelection.findObjectToReview(report));
            }
            return undefined;
        });

    }

    // THROUGH THE COMMAND, SO THE COCKPIT'S FEATURE FLAG AND OPT-IN WARNING APPLY TO THIS BUTTON AS TO THE PALETTE
    static openRecordTypesTab(objectApiName?: string): Thenable<unknown> {

        return vscode.commands.executeCommand('treecipe.openRecipeCockpit', {
            focusRecordTypes: true,
            ...( objectApiName ? { objectApiName } : {} )
        });

    }

    static isCompletionNotificationSuppressed(generateTreecipeOptions: unknown): boolean {

        return typeof generateTreecipeOptions === 'object'
                && generateTreecipeOptions !== null
                && (generateTreecipeOptions as { isCompletionNotificationSuppressed?: unknown }).isCompletionNotificationSuppressed === true;

    }

    private showConfigurationCreatedNotification(configurationFilePath: string) {

        const workspaceRoot = VSCodeWorkspaceService.getWorkspaceRoot();
        const displayPath = VSCodeWorkspaceService.toWorkspaceRelativeDisplayPath(configurationFilePath, workspaceRoot);

        void VSCodeWorkspaceService.showCreatedFilesNotification(`Created "${displayPath}".`, [
            { label: OPEN_CONFIGURATION_FILE_ACTION_LABEL, targetPath: configurationFilePath, kind: 'openInEditor' },
            { label: REVEAL_IN_EXPLORER_ACTION_LABEL, targetPath: configurationFilePath, kind: 'revealInExplorer' }
        ]);

    }

    private showRecipeRunGeneratedNotification(generatedRecipeRun: IGeneratedRecipeRun, workspaceRoot: string, isSavedRecordTypeSelectionUsed = false) {

        const displayPath = VSCodeWorkspaceService.toWorkspaceRelativeDisplayPath(generatedRecipeRun.runFolderPath, workspaceRoot);
        const recipeCount = generatedRecipeRun.recipeFilePaths.length;

        const actions: ICreatedFileNotificationAction[] = [
            { label: REVEAL_IN_EXPLORER_ACTION_LABEL, targetPath: generatedRecipeRun.runFolderPath, kind: 'revealInExplorer' }
        ];
        if ( recipeCount > 0 ) {
            actions.push({ label: OPEN_RECIPE_ACTION_LABEL, targetPath: generatedRecipeRun.recipeFilePaths[0], kind: 'openInEditor' });
        }

        const generatedMessage = `Generated ${recipeCount} relationship-tree recipe${recipeCount === 1 ? '' : 's'} in "${displayPath}".`;

        if ( !isSavedRecordTypeSelectionUsed ) {
            void VSCodeWorkspaceService.showCreatedFilesNotification(generatedMessage, actions);
            return;
        }

        void VSCodeWorkspaceService.showCreatedFilesNotification(
            `${generatedMessage} ${SAVED_RECORD_TYPE_SELECTION_USED_MESSAGE}`,
            actions,
            [{ label: CHANGE_RECORD_TYPES_ACTION_LABEL, run: () => ExtensionCommandService.openRecordTypesTab() }]
        );

    }

    /*
        Generate Treecipe behind a cancellable progress notification (#216), for the same reason as the
        picklist dependency generation below: Notification is the location that can offer a cancel.
        The notification closes however the task ends, so the completion notification is shown by
        the caller AFTER it, never beside a spinner still reading "Writing recipe files".
    */
    private async runWithRecipeGenerationProgress<TResult>(
                        runGeneration: (generationProgress: IRecipeGenerationProgress) => Promise<TResult>): Promise<TResult> {

        return await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: GENERATE_TREECIPE_PROGRESS_TITLE,
            cancellable: true
        }, async (progress, cancellationToken) => {

            const generationProgress: IRecipeGenerationProgress = {
                report: (message: string) => progress.report({ message }),
                isCancellationRequested: () => cancellationToken.isCancellationRequested
            };

            return await runGeneration(generationProgress);

        });

    }

    /*
        Runs one generation phase behind a cancellable progress notification.

        Notification rather than the status bar, which is where this started. ProgressLocation.Window
        "supports neither cancellation nor discrete progress" (vscode.d.ts): it renders no cancel
        button, so the token it hands you never fires. Cancelling the walk is the more useful of the
        two, so the location that can actually offer it wins, and it puts this command in line with
        the check and the writeback rather than apart from them.

        The port handed to the service is deliberately narrow -- two plain functions, no vscode type
        -- so what the walk reports and where it stops are testable without a withProgress double.
    */
    private async runWithPicklistDependencyGenerationProgress<TPhaseResult>(
                        initialMessage: string,
                        runPhase: (generationProgress: IPicklistDependencyGenerationProgress) => Promise<TPhaseResult>): Promise<TPhaseResult> {

        return await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Generate Picklist Dependency Tests',
            cancellable: true
        }, async (progress, cancellationToken) => {

            progress.report({ message: initialMessage });

            const generationProgress: IPicklistDependencyGenerationProgress = {
                report: (message: string) => progress.report({ message }),
                isCancellationRequested: () => cancellationToken.isCancellationRequested
            };

            return await runPhase(generationProgress);

        });

    }

    /*
        tsconfig sets "strict": false, so a catch binding is implicitly any and reading .message off
        it compiles. A thrown null or undefined would then throw AGAIN inside the catch, which is
        exactly where the surrounding blocks are trying to keep a failure from escalating -- a
        report that could not be written would report the whole run as failed.
    */
    private describeCaughtError(caughtError: unknown): string {
        return caughtError instanceof Error ? caughtError.message : String(caughtError);
    }

    /*
        Every warning the run raised, one per line, for the output channel behind "View details".
    */
    private buildPicklistDependencyWarningReport(skippedFields: IPicklistDependencySkippedField[]): string {

        const reportLines = skippedFields.map(skippedField => `- ${skippedField.warning}`);

        return [
            'PICKLIST DEPENDENCY GENERATION WARNINGS',
            '',
            PicklistDependencyTestService.buildSkippedFieldSummary(skippedFields),
            '',
            ...reportLines
        ].join('\n');

    }

    /*
        The single end-of-run report.

        Warnings used to fire as up to four separate toasts DURING the walk, before the user knew
        whether generation had even succeeded. They are held to the end and grouped by reason
        instead, so what arrives is one message about a finished run rather than a stream of
        interruptions about a running one.
    */
    private async showPicklistDependencyGenerationSummary(summaryMessage: string,
                                                            skippedFields: IPicklistDependencySkippedField[]) {

        if ( skippedFields.length === 0 ) {
            vscode.window.showInformationMessage(summaryMessage);
            return;
        }

        const viewWarningDetailsSelection = await vscode.window.showWarningMessage(
            `${summaryMessage} ${PicklistDependencyTestService.buildSkippedFieldSummary(skippedFields)}`,
            VIEW_GENERATION_WARNING_DETAILS_ACTION_LABEL
        );

        if ( viewWarningDetailsSelection === VIEW_GENERATION_WARNING_DETAILS_ACTION_LABEL ) {
            VSCodeWorkspaceService.showPicklistDependencyCheckReport(this.buildPicklistDependencyWarningReport(skippedFields));
        }

    }

    /*
        Shared by the generate command and the end to end command. Returns undefined when there is
        nothing to generate or the user declined an overwrite, both of which are already reported --
        callers stop quietly rather than reporting a second time.

        The run is in three parts for a reason the shape makes easy to miss: read, ASK, write. The
        confirmation sits between two progress scopes rather than inside one, because it is the point
        at which the user decides whether the write happens at all -- and a spinner is not something
        to leave running behind a question about whether to proceed.
    */
    private async generatePicklistDependencyClasses(extensionPath: string, workspaceRoot: string): Promise<IPicklistDependencyGenerationResult | undefined> {

        const fullPathToObjectsDirectory = ConfigurationService.resolveObjectsDirectoryPath(workspaceRoot);

        if ( !fs.existsSync(fullPathToObjectsDirectory) ) {
            throw new Error(`No objects directory found at "${fullPathToObjectsDirectory}". Check the "salesforceObjectsPath" value in treecipe.config.json, or re-run "Initiate Configuration File", and run the command again.`);
        }

        const objectsTargetUri = vscode.Uri.file(fullPathToObjectsDirectory);

        const packageDirectoryPath = PicklistDependencyTestService.resolveDefaultPackageDirectoryPath(workspaceRoot);
        const classesDirectoryPath = PicklistDependencyTestService.getClassesDirectoryPath(packageDirectoryPath);
        PicklistDependencyTestService.assertClassesDirectoryContainedInWorkspace(classesDirectoryPath, workspaceRoot);

        /*
            The suite is written to a sibling of the classes directory, which is a second set of path
            segments that resolveDefaultPackageDirectoryPath never saw. Checked here for the reason
            the classes path is: writeFileSync follows a symlink wherever it points.
        */
        const testSuitesDirectoryPath = PicklistDependencyTestService.getTestSuitesDirectoryPath(classesDirectoryPath);
        PicklistDependencyTestService.assertTestSuitesDirectoryContainedInWorkspace(testSuitesDirectoryPath, workspaceRoot);

        const specsClassFilePath = PicklistDependencyTestService.getSpecsClassFilePath(classesDirectoryPath);
        const specsClassName = PicklistDependencyTestService.getSpecsClassName();
        const specsTestClassFilePath = PicklistDependencyTestService.getSpecsTestClassFilePath(classesDirectoryPath);
        const specsTestClassName = PicklistDependencyTestService.getSpecsTestClassName();

        const sourceApiVersion = PicklistDependencyTestService.getSourceApiVersion(workspaceRoot);

        /*
            Reading and planning share one scope. Both run before anything is written, so cancelling
            anywhere in here leaves the generated files exactly as they were -- which is what lets
            this half be cancellable without any question about what to do with a partial write.
        */
        const collectionPhaseResult = await this.runWithPicklistDependencyGenerationProgress(
            'Reading picklist dependency metadata...',
            async (generationProgress) => {

                /*
                    A dependent picklist can take its values from a GLOBAL value set, whose values live
                    beside the objects directory rather than in the field file. Spec generation reads them
                    from this singleton, so it is initialized here for the same reason recipe generation
                    initializes it -- the sets may have changed since the window opened.
                */
                const isMissingGlobalValueSetsDirectoryWarningShown = false;
                const pathToSalesforceMetadataParentDirectory = ConfigurationService.resolveSalesforceMetadataParentPath(fullPathToObjectsDirectory, workspaceRoot);
                await GlobalValueSetSingleton.getInstance().initialize(pathToSalesforceMetadataParentDirectory, isMissingGlobalValueSetsDirectoryWarningShown);

                const collectionResult = await PicklistDependencyTestService.collectSpecDetailsByObjectsDirectory(
                    objectsTargetUri, new Set(), generationProgress
                );

                /*
                    Returned as one shape or the other rather than as optional fields, so the caller
                    cannot reach for a plan that a cancelled or empty run never built.
                */
                if ( collectionResult.cancelled || collectionResult.specDetails.length === 0 ) {
                    return { collectionResult, plannedGeneration: undefined };
                }

                generationProgress.report(`Resolving what would change for ${collectionResult.specDetails.length} spec(s)...`);

                const specsTestClassBody = PicklistDependencyTestService.buildSpecsTestApexClassBody(collectionResult.specDetails);

                /*
                    Merged with whatever suite is already on disk, once, so the same content is both
                    previewed and written. A suite is a grouping a team curates -- a member someone
                    added by hand is kept rather than reset away by a regeneration.
                */
                const mergedTestSuiteContent = PicklistDependencyTestService.buildTestSuiteContentByClassesDirectory(classesDirectoryPath);

                /*
                    Resolved before anything is written, so the run can be cancelled with the generated
                    files exactly as they were. The generated classes are meant to be committed and edited
                    -- declare the dependency you intend, watch the test go red, fix the org -- and that
                    workflow does not survive a regeneration that silently replaces the edit.
                */
                const specsChangePlan = PicklistDependencyTestService.buildSpecsChangePlan(
                    classesDirectoryPath,
                    collectionResult.specDetails,
                    sourceApiVersion,
                    collectionResult.recordTypeSpecDetails,
                    specsTestClassBody,
                    mergedTestSuiteContent.content
                );

                return { collectionResult, plannedGeneration: { specsChangePlan, specsTestClassBody, mergedTestSuiteContent } };

            }
        );

        const collectionResult = collectionPhaseResult.collectionResult;

        /*
            A cancelled walk is reported on its own terms. Its result is partial by construction, so
            it must never fall through to the "no dependent picklists were found" message below --
            that would report an empty project to someone who simply stopped the run.
        */
        if ( collectionResult.cancelled ) {
            vscode.window.showInformationMessage('Picklist dependency spec generation cancelled. No files were changed.');
            return undefined;
        }

        if ( collectionResult.specDetails.length === 0 ) {

            /*
                The skips are folded into this one message rather than reported separately. "Nothing
                was found" and "17 fields were skipped" are the same news when every candidate was
                skipped, and showing them as two toasts invites reading them as two problems.
            */
            await this.showPicklistDependencyGenerationSummary(
                `No dependent picklists were found in "${fullPathToObjectsDirectory}". No Apex spec file was written.`,
                collectionResult.skippedFields
            );
            return undefined;

        }

        const plannedGeneration = collectionPhaseResult.plannedGeneration;

        /*
            Unreachable: the phase returns a plan for exactly the runs this point is reached on. It is
            checked rather than asserted away so a later early-return inside that phase becomes a
            reported stop rather than "undefined" spliced into the summary.
        */
        if ( !plannedGeneration ) {
            vscode.window.showWarningMessage('Picklist dependency spec generation could not resolve what would change. Nothing was written.');
            return undefined;
        }

        const { specsChangePlan, specsTestClassBody, mergedTestSuiteContent } = plannedGeneration;

        const confirmedRegeneration = await this.confirmPicklistDependencySpecsChangePlan(specsChangePlan, classesDirectoryPath);

        if ( !confirmedRegeneration ) {

            /*
                Declining the overwrite is the one path where the skips are most worth having: the
                user is deciding whether this generation is worth taking, and before the warnings
                were rolled up they fired ahead of this prompt and so were seen. Reporting them here
                keeps that.
            */
            await this.showPicklistDependencyGenerationSummary(
                'Picklist dependency specs were not regenerated, so no files were changed.',
                collectionResult.skippedFields
            );
            return undefined;

        }

        const writePhaseResult = await this.runWithPicklistDependencyGenerationProgress(
            `Writing ${collectionResult.specDetails.length} picklist dependency spec(s)...`,
            async (generationProgress) => {

                /*
                    The plan built for the preview is handed to the writer rather than rebuilt, so what was
                    shown in the diff is literally what gets written -- and every object's Apex body is
                    constructed once per run instead of twice.
                */
                const specsClassWriteResult = PicklistDependencyTestService.writeSpecsClassFiles(
                    classesDirectoryPath,
                    collectionResult.specDetails,
                    sourceApiVersion,
                    collectionResult.recordTypeSpecDetails,
                    specsChangePlan,
                    generationProgress
                );

                PicklistDependencyTestService.writeSpecsTestClassFiles(
                    classesDirectoryPath,
                    specsTestClassBody,
                    sourceApiVersion
                );

                /*
                    An unparseable existing suite arrives here as its own exact content, so this is a
                    no-op in that case and the user's file survives untouched. The warning below is
                    what tells them it happened.
                */
                PicklistDependencyTestService.writeSpecsTestSuiteFile(
                    classesDirectoryPath,
                    mergedTestSuiteContent.content
                );

                generationProgress.report('Writing the spec manifest...');

                /*
                    Written from the SAME collectionResult the Apex above was emitted from, in the same run,
                    after the write the user approved. That is the whole point of the artifact: the Explorer
                    reads this instead of re-walking the source XML at panel-open time, so the panel and the
                    generated specs cannot be two derivations of metadata that has moved between them.

                    It goes under the treecipe directory rather than beside the .cls files: a stray json in a
                    package directory is not valid Salesforce metadata and would ride into "sf project
                    deploy" and fail the deploy it describes.
                */
                const specsFolderPath = path.join(workspaceRoot, ConfigurationService.getPicklistDependencySpecsFolderPath());

                const manifest = PicklistDependencyManifestService.buildManifest(
                    collectionResult,
                    fullPathToObjectsDirectory,
                    classesDirectoryPath,
                    PicklistDependencyManifestService.getGeneratorVersion(extensionPath),
                    VSCodeWorkspaceService.getNowIsoDateTimestamp(),
                    PicklistDependencyManifestService.buildSourceFingerprint(fullPathToObjectsDirectory)
                );

                const manifestFilePath = PicklistDependencyManifestService.writeManifest(specsFolderPath, manifest);

                generationProgress.report('Adding or updating framework classes...');

                const frameworkScaffoldResult = PicklistDependencyTestService.scaffoldMissingFrameworkClasses(extensionPath, classesDirectoryPath);

                return { specsClassWriteResult, manifestFilePath, frameworkScaffoldResult };

            }
        );

        const { specsClassWriteResult, manifestFilePath, frameworkScaffoldResult } = writePhaseResult;

        const perObjectClassCount = Object.keys(specsClassWriteResult.perObjectClassFilePathsByObjectApiName).length;

        /*
            The run as DATA, so the one line the toast gets and the document that carries the run in
            full are built from the same facts rather than assembled twice.
        */
        const generationSummaryDetail: IPicklistDependencyGenerationSummaryDetail = {
            specCount: collectionResult.specDetails.length,
            perObjectClassCount,
            specsClassName,
            specsTestClassName,
            testSuiteName: PicklistDependencyTestService.getTestSuiteName(),
            classesDirectoryPath,
            manifestFilePath,
            recordTypeSpecCount: collectionResult.recordTypeSpecDetails.length,
            scaffoldedClassNames: frameworkScaffoldResult.scaffoldedClassNames,
            refreshedClassNames: frameworkScaffoldResult.refreshedClassFilePaths.map(refreshedFilePath => path.basename(refreshedFilePath)),
            restoredMetaXmlClassNames: frameworkScaffoldResult.restoredMetaXmlClassNames,
            frameworkClassesNotUpdated: PicklistDependencyTestService.getFrameworkClassesNotUpdated(frameworkScaffoldResult),
            removedStaleClassFileNames: specsClassWriteResult.removedStaleClassFilePaths.map(staleFilePath => path.basename(staleFilePath))
        };

        const generationSummary = PicklistDependencyTestService.buildGenerationSummaryToastMessage(generationSummaryDetail);

        /*
            The one thing here that is NOT part of the run report: a missing framework class means the
            generated Apex will not compile at all. Appending that to a success message, as an
            information toast VS Code truncates, would drop a blocker to the bottom of two sentences
            of good news -- so it keeps its own warning, which is what it had before the roll-up.
        */
        if ( frameworkScaffoldResult.unavailableClassNames.length > 0 ) {
            VSCodeWorkspaceService.showWarningMessage(`${specsClassName}.cls was generated, but the required framework class(es) ${frameworkScaffoldResult.unavailableClassNames.join(', ')} could not be added to "${classesDirectoryPath}" and are not already present. The generated class will not compile until they are added from the Salesforce Data Treecipe repository.`);
        }

        /*
            Also kept out of the run report, for the opposite reason to the one above: this is the
            only thing generation does that REPLACES a file the user already had. It is not a
            blocker -- the refresh is what makes the generated Apex compile -- but folding "we
            overwrote six of your files" into a success toast is how a user finds out from their
            git diff instead of from us.
        */
        /*
            Every class the run could not bring up to date, in one warning rather than one per
            reason -- see buildFrameworkClassesNotUpdatedWarning. Kept out of the run report for the
            same reason the unavailable one is: the deploy may not compile, which is a blocker
            rather than a footnote on a success message.
        */
        const frameworkClassesNotUpdatedWarning = PicklistDependencyTestService.buildFrameworkClassesNotUpdatedWarning(frameworkScaffoldResult);
        if ( frameworkClassesNotUpdatedWarning ) {
            VSCodeWorkspaceService.showWarningMessage(frameworkClassesNotUpdatedWarning);
        }

        /*
            Also kept out of the run report, for the opposite reason to the two above: this is the
            only thing generation does that REPLACES a file the user already had. It is not a
            blocker -- the refresh is what makes the generated Apex compile -- but folding "we
            overwrote your files" into a success toast is how a user finds out from their git diff
            instead of from us.

            The PATHS are named, not the class names: a refresh writes to whichever path held the
            class, so naming one directory would send the reader to the wrong place for a copy that
            sat at the classes root. Capped for the truncation reason buildLegacyArtifactWarning
            documents.
        */
        if ( frameworkScaffoldResult.refreshedClassFilePaths.length > 0 ) {
            VSCodeWorkspaceService.showWarningMessage(`These picklist dependency framework file(s) were from an earlier Salesforce Data Treecipe version and have been overwritten with the version ${specsClassName}.cls is generated against: ${frameworkScaffoldResult.refreshedClassFilePaths.join(', ')}. The generated specs call the framework directly and would not have compiled otherwise. Review them in your diff -- any local edits to these classes have been replaced.`);
        }

        /*
            The document is a REPORT ON a finished write, not a step of it: the Apex, the suite and
            the manifest are all on disk by now, and a workspace that will not take one more markdown
            file has not undone any of that. So a failure here warns about the report and leaves the
            run reporting the success it actually had.
        */
        let generationSummaryFilePath: string | undefined;
        try {

            /*
                Derived from the manifest that was just written rather than re-resolved from the
                configuration. "The summary is a sibling of the manifest" is load bearing -- a stray
                file in a package directory breaks "sf project deploy" -- and building the path a
                second way makes that hold only while two expressions happen to agree.
            */
            generationSummaryFilePath = PicklistDependencyTestService.writeGenerationSummaryDocument(
                path.dirname(manifestFilePath),
                PicklistDependencyTestService.buildGenerationSummaryMarkdown(generationSummaryDetail)
            );

        } catch (summaryDocumentError) {

            VSCodeWorkspaceService.showWarningMessage(
                `The picklist dependency specs were generated, but the summary document could not be written (${this.describeCaughtError(summaryDocumentError)}). `
                + `Nothing that was generated is affected -- the Apex, the test suite and the manifest are all written.`
            );

        }

        /*
            Surfaced after generation rather than before it: the new classes are written either way,
            and the warning is about cleaning up what an earlier version left behind.
        */
        /*
            Kept as its own warning rather than folded into the run report: the suite is what "Run
            Picklist Dependency Check" invokes, so a suite this could not register the tests in means
            the check will not find them. That is a blocker, not a footnote on a success message.
        */
        if ( mergedTestSuiteContent.isExistingFileUnparseable ) {
            VSCodeWorkspaceService.showWarningMessage(
                PicklistDependencyTestService.buildUnparseableTestSuiteWarning(
                    PicklistDependencyTestService.getTestSuiteFilePath(classesDirectoryPath)
                )
            );
        }
        if ( mergedTestSuiteContent.isExistingFileUnreadable ) {
            VSCodeWorkspaceService.showWarningMessage(
                PicklistDependencyTestService.buildUnreadableTestSuiteWarning(
                    PicklistDependencyTestService.getTestSuiteFilePath(classesDirectoryPath)
                )
            );
        }

        const legacyArtifactPaths = PicklistDependencyTestService.detectLegacyGeneratedArtifacts(classesDirectoryPath);
        if ( legacyArtifactPaths.length > 0 ) {
            VSCodeWorkspaceService.showWarningMessage(PicklistDependencyTestService.buildLegacyArtifactWarning(legacyArtifactPaths));
        }

        return {
            classesDirectoryPath,
            specsClassFilePath,
            specCount: collectionResult.specDetails.length,
            generationSummary,
            generationSummaryFilePath,
            manifestFilePath,
            skippedFields: collectionResult.skippedFields
        };

    }

    /*
        Returns undefined both when no org is authenticated and when the quick pick is dismissed. The
        first case is reported here, because an empty picker would leave the user with nothing to
        select and no indication that authentication is what is missing.
    */
    /*
        Whether to go ahead with a regeneration, given what it would do.

        Returns true without prompting when the plan changes nothing: regenerating from unchanged
        metadata is a no-op now that emission is deterministic, and a modal asking permission to
        rewrite files with their own content is noise that trains the user to click through.
    */
    private async confirmPicklistDependencySpecsChangePlan(specsChangePlan: ISpecsChangePlan, classesDirectoryPath: string): Promise<boolean> {

        /*
            Two runs need no prompt: one that changes nothing (regenerating from unchanged metadata
            is a no-op now that emission is deterministic), and one that only adds files, which
            takes nothing away to review.
        */
        if ( !specsChangePlan.hasChanges || !PicklistDependencyTestService.planReplacesExistingContent(specsChangePlan) ) {
            return true;
        }

        const changeReport = PicklistDependencyTestService.buildSpecsChangeReport(specsChangePlan);

        // A NEW FILE HAS NO ON DISK SIDE TO COMPARE AGAINST, SO ONLY WHAT WOULD BE REPLACED IS OFFERED
        const diffableFiles = specsChangePlan.plannedFiles.filter(plannedFile => plannedFile.changeType === 'changed');

        const promptMessage = `Regenerating picklist dependency specs in "${classesDirectoryPath}" will:\n\n${changeReport}\n\nCommitted files are best reviewed as a diff afterwards; anything uncommitted is replaced.`;

        let hasOpenedDiff = false;

        while ( true ) {

            const canOfferDiff = diffableFiles.length > 0 && ( !hasOpenedDiff || diffableFiles.length > 1 );
            const diffActionLabel = hasOpenedDiff ? 'Show Another Diff' : 'Show Diff';
            const promptActions = canOfferDiff ? ['Generate', diffActionLabel] : ['Generate'];

            /*
                Modal ONLY until a diff has been opened.

                A VS Code modal blocks the whole workbench, so re-showing one over the diff editor
                would make the diff unreadable: the user would have to dismiss the dialog to look at
                what they just asked to see, and dismissing cancels the run. Once a diff is open the
                confirmation continues as a notification, which leaves the editor interactive while
                still carrying the same two choices.
            */
            const selectedAction = hasOpenedDiff
                ? await vscode.window.showWarningMessage(
                    `Review the diff, then choose. ${changeReport.split('\n')[0]}`, ...promptActions
                )
                : await vscode.window.showWarningMessage(promptMessage, { modal: true }, ...promptActions);

            if ( selectedAction === 'Generate' ) {
                return true;
            }

            if ( selectedAction !== diffActionLabel ) {
                // DISMISSED OR CANCELLED -- NOTHING IS WRITTEN
                return false;
            }

            await this.showPicklistDependencySpecsDiff(diffableFiles);
            hasOpenedDiff = true;

        }

    }

    private async showPicklistDependencySpecsDiff(diffableFiles: IPlannedSpecsFile[]) {

        let fileToDiff = diffableFiles[0];

        if ( diffableFiles.length > 1 ) {

            const selectedFileItem = await vscode.window.showQuickPick(
                diffableFiles.map(diffableFile => ({
                    label: path.basename(diffableFile.filePath),
                    description: diffableFile.objectApiName,
                    detail: diffableFile.filePath
                })),
                { placeHolder: 'Select the generated file to compare against what would be written', ignoreFocusOut: true }
            );

            if ( !selectedFileItem ) {
                return;
            }

            fileToDiff = diffableFiles.find(diffableFile => diffableFile.filePath === selectedFileItem.detail);

        }

        await VSCodeWorkspaceService.showDiffForProposedContent(
            fileToDiff.filePath,
            fileToDiff.proposedContent,
            `${path.basename(fileToDiff.filePath)} (on disk) ↔ (would be generated)`
        );

    }

    private async promptForPicklistDependencyTargetOrg(): Promise<string | undefined> {

        const selectedOrgDetail = await SalesforceOrgService.promptForAuthorizedOrg('Select the Salesforce org to check picklist dependencies against');

        return selectedOrgDetail?.targetOrgIdentifier;

    }

    /*
        Deploys when needed, runs the generated tests, then reports to the output channel, a summary
        notification and an artifact folder.

        alwaysDeploy is what separates the two callers. The check command deploys only when the test
        class is absent, so an unchanged registry is not redeployed on every run. The end to end
        command has just rewritten those classes, so the org copy is stale by definition and a
        conditional deploy would run yesterday's contract against today's metadata.
    */
    private async deployRunAndReportPicklistDependencyCheck(targetOrgIdentifier: string,
                                                            workspaceRoot: string,
                                                            classesDirectoryPath: string,
                                                            alwaysDeploy: boolean) {

        const checkOutcome = await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Picklist Dependency Check',
            cancellable: true
        }, async (progress, cancellationToken) => {

            const registerCancellation = (cancelRun: () => void) => {
                cancellationToken.onCancellationRequested(() => cancelRun());
            };

            let deployRequired = alwaysDeploy;

            // ALWAYS-DEPLOY ARRIVES HERE BECAUSE THE CLASSES WERE JUST REWRITTEN, NOT BECAUSE THE ORG WAS ASKED
            let deployReason: PicklistDependencyDeployReason = 'specsClassesJustRegenerated';

            if ( !deployRequired ) {

                progress.report({ message: `Checking ${targetOrgIdentifier} for the generated test suite...` });
                deployRequired = !(await PicklistDependencyCheckService.isSpecsTestSuiteDeployedInOrg(targetOrgIdentifier));
                deployReason = 'specsTestSuiteAbsentFromOrg';

                if ( cancellationToken.isCancellationRequested ) {
                    return undefined;
                }

            }

            if ( deployRequired ) {

                /*
                    Validated before the confirmation is built, because the confirmation lists the
                    files that will be sent. A workspace where generation never ran would otherwise
                    show an approval dialog offering zero files, and only produce the actionable
                    "run Generate first" error once the user had approved it.
                */
                PicklistDependencyCheckService.assertDeployableClassesExist(classesDirectoryPath);

                const confirmedDeploySelection = await vscode.window.showWarningMessage(
                    PicklistDependencyCheckService.buildDeployConfirmationMessage(classesDirectoryPath, targetOrgIdentifier, deployReason),
                    { modal: true },
                    'Deploy and Run'
                );

                if ( confirmedDeploySelection !== 'Deploy and Run' ) {
                    vscode.window.showInformationMessage('Picklist dependency check cancelled. Nothing was deployed.');
                    return undefined;
                }

                progress.report({ message: `Deploying picklist dependency classes to ${targetOrgIdentifier}...` });

                const deploySummary = await PicklistDependencyCheckService.deployPicklistDependencyClasses(
                    classesDirectoryPath,
                    targetOrgIdentifier,
                    registerCancellation
                );

                vscode.window.showInformationMessage(deploySummary);

            }

            if ( cancellationToken.isCancellationRequested ) {
                return undefined;
            }

            progress.report({ message: `Running ${PicklistDependencyCheckService.getSpecsTestClassName()} against ${targetOrgIdentifier}...` });

            try {
                return await PicklistDependencyCheckService.runPicklistDependencyTests(targetOrgIdentifier, registerCancellation);
            } catch (testRunError) {

                // A CANCEL IS NOT AN ERROR: ITS MESSAGE SAYS WHETHER THE TEST JOB WAS ABORTED IN THE ORG
                if ( testRunError instanceof PicklistDependencyTestRunCancelledError ) {
                    vscode.window.showInformationMessage(testRunError.message);
                    return undefined;
                }

                throw testRunError;

            }

        });

        // UNDEFINED MEANS THE USER CANCELLED OR DECLINED THE DEPLOY, BOTH OF WHICH ALREADY REPORTED
        if ( !checkOutcome ) {
            return;
        }

        const report = PicklistDependencyCheckService.buildOutputChannelReport(targetOrgIdentifier, checkOutcome);
        VSCodeWorkspaceService.showPicklistDependencyCheckReport(report);

        /*
            The output channel is cleared on every run, so the results are also written to the
            treecipe directory -- a run that found drift leaves something committable and
            diffable behind rather than only an on screen report.
        */
        const isoDateTimestamp = VSCodeWorkspaceService.getNowIsoDateTimestamp();
        const resultsFolderPath = `${workspaceRoot}/${ConfigurationService.getPicklistDependencyResultsFolderPath()}`;

        const runResultsFolderPath = PicklistDependencyCheckService.writeCheckResultArtifacts(
            resultsFolderPath,
            targetOrgIdentifier,
            isoDateTimestamp,
            checkOutcome
        );

        const resultSummaryMessage = PicklistDependencyCheckService.buildResultSummaryMessage(checkOutcome);
        const summaryWithArtifactPath = `${resultSummaryMessage} Results written to "${runResultsFolderPath}".`;

        if ( checkOutcome.passed ) {
            vscode.window.showInformationMessage(summaryWithArtifactPath);
        } else {
            VSCodeWorkspaceService.showWarningMessage(summaryWithArtifactPath);
        }

    }

    /*
        Puts the deploy offer, with everything the run has to show alongside it.

        Reading what just happened does not cost the deploy offer -- showing the summary and stopping
        would make "View Summary" a choice between understanding the run and finishing it, which is
        the same reason "View Details" has always re-offered. So each inspect action is handled and
        the offer is put again, and each is offered ONCE, which is what makes the loop terminate:
        every pass either ends the run or spends an action, and there are at most three.
    */
    private async offerPicklistDependencyRunAgainstOrg(generationCompleteMessage: string,
                                                        generationResult: IPicklistDependencyGenerationResult): Promise<string | undefined> {

        const inspectActionHandlerByLabel: Record<string, () => Promise<void>> = {};

        // NO DOCUMENT MEANS NO BUTTON: THE SUMMARY WRITE IS ALLOWED TO HAVE FAILED WITHOUT FAILING THE RUN
        if ( generationResult.generationSummaryFilePath ) {
            const generationSummaryFilePath = generationResult.generationSummaryFilePath;
            inspectActionHandlerByLabel[VIEW_GENERATION_SUMMARY_ACTION_LABEL] = async () => {
                await VSCodeWorkspaceService.showMarkdownPreview(generationSummaryFilePath);
            };
        }

        inspectActionHandlerByLabel[OPEN_PICKLIST_DEPENDENCY_EXPLORER_ACTION_LABEL] = async () => {
            await vscode.commands.executeCommand('treecipe.openPicklistDependencyExplorer');
        };

        if ( generationResult.skippedFields.length > 0 ) {
            inspectActionHandlerByLabel[VIEW_GENERATION_WARNING_DETAILS_ACTION_LABEL] = async () => {
                VSCodeWorkspaceService.showPicklistDependencyCheckReport(
                    this.buildPicklistDependencyWarningReport(generationResult.skippedFields)
                );
            };
        }

        let offerMessage = generationCompleteMessage;

        while ( true ) {

            const offeredActionLabels = [RUN_AGAINST_ORG_ACTION_LABEL, ...Object.keys(inspectActionHandlerByLabel)];

            const selection = await vscode.window.showInformationMessage(offerMessage, ...offeredActionLabels);

            const selectedInspectActionHandler = selection ? inspectActionHandlerByLabel[selection] : undefined;
            if ( !selectedInspectActionHandler ) {
                return selection;
            }

            /*
                Opening what the run produced is subject to the SAME rule as writing it: the Apex,
                the suite and the manifest are already on disk, so a markdown preview that will not
                open (the built-in markdown extension disabled) or an explorer that throws is a
                failed VIEW of a successful generation. Unguarded, that rejection would leave the
                command's catch reporting a completed run as an error -- and would silently drop the
                deploy offer with it.
            */
            try {
                await selectedInspectActionHandler();
            } catch (inspectActionError) {
                VSCodeWorkspaceService.showWarningMessage(
                    `"${selection}" could not be opened (${this.describeCaughtError(inspectActionError)}). `
                    + `The generated picklist dependency specs are unaffected.`
                );
            }

            delete inspectActionHandlerByLabel[selection as string];

            offerMessage = 'Deploy the generated picklist dependency specs and run them against an org now?';

        }

    }

    /*
        Generates the contract, then OFFERS to run it against an org in the same invocation.

        The offer comes after generation rather than before it. Generating is the useful half on its
        own -- a user reviewing what changed, or working without an org to hand, wants the files and
        nothing else -- so the run is opt in and dismissing the prompt leaves a completed generation
        rather than a cancelled command.
    */
    async generatePicklistDependencyTests(extensionPath: string) {

        try {

            const workspaceRoot = VSCodeWorkspaceService.getWorkspaceRoot();
            if ( !workspaceRoot ) {
                throw new Error('There doesn\'t seem to be any folders or a workspace in this VSCode Window.');
            }

            const generationResult = await this.generatePicklistDependencyClasses(extensionPath, workspaceRoot);
            if ( !generationResult ) {
                return;
            }

            await VSCodeWorkspaceService.openFileInEditor(generationResult.specsClassFilePath);

            /*
                Opened after the spec class, so the run report is what the user is left looking at:
                the class answers "what did it write", the summary answers "what do I do now".

                Guarded for the same reason the button that re-opens it is: a preview that will not
                open is a failed view of a generation that succeeded, and must not turn one into the
                other. Silent here rather than a warning -- the toast that follows carries "View
                Summary", so the document is still one click away and a second interruption before
                the run has even been reported would be noise.
            */
            if ( generationResult.generationSummaryFilePath ) {
                try {
                    await VSCodeWorkspaceService.showMarkdownPreview(generationResult.generationSummaryFilePath);
                } catch {
                    // THE "View Summary" BUTTON BELOW IS THE RECOVERY, SO THIS NEEDS NO REPORT OF ITS OWN
                }
            }

            /*
                ONE message closes the run: what was generated, what was skipped and why, and the
                offer to run it. The skips used to arrive as their own toasts partway through the
                walk; folding them in here is what makes this the report of a finished run rather
                than the last of several interruptions during a running one.
            */
            const skippedFieldSummary = PicklistDependencyTestService.buildSkippedFieldSummary(generationResult.skippedFields);
            const generationCompleteMessage = skippedFieldSummary
                ? `${generationResult.generationSummary} ${skippedFieldSummary} Deploy and run them against an org now?`
                : `${generationResult.generationSummary} Deploy and run them against an org now?`;

            const runAgainstOrgSelection = await this.offerPicklistDependencyRunAgainstOrg(generationCompleteMessage, generationResult);

            if ( runAgainstOrgSelection !== RUN_AGAINST_ORG_ACTION_LABEL ) {
                return;
            }

            const targetOrgIdentifier = await this.promptForPicklistDependencyTargetOrg();
            if ( !targetOrgIdentifier ) {
                return;
            }

            // ALWAYS DEPLOYS: THE CLASSES WERE JUST REWRITTEN, SO THE ORG COPY IS STALE BY DEFINITION
            await this.deployRunAndReportPicklistDependencyCheck(
                targetOrgIdentifier,
                workspaceRoot,
                generationResult.classesDirectoryPath,
                true
            );

        } catch(error) {

            const commandName = 'generatePicklistDependencyTests';
            ErrorHandlingService.handleCapturedError(error, commandName);

        }

    }

    /*
        Writes the intent a developer declared in the generated Apex specs back into source metadata.

        This runs OPPOSITE to Generate. Generate reads metadata and emits Apex; this reads the Apex
        -- including whatever the developer edited into it -- and reconciles the metadata to match.
        It is the half that closes the loop the picklist dependency check opens: the check tells you
        "cle no longer unlocks plant", the spec is where you declare that it should, and until now
        translating that back into valueSettings was a hand transpose across blocks the failure
        message does not point at.

        Nothing is written before the user sees what would change. The report is shown first and
        declining leaves every file untouched, because rewriting a developer's source metadata is
        not something to do on an assumption about what they meant.
    */
    async updatePicklistDependencyMetadata() {

        try {

            const workspaceRoot = VSCodeWorkspaceService.getWorkspaceRoot();
            if ( !workspaceRoot ) {
                throw new Error('There doesn\'t seem to be any folders or a workspace in this VSCode Window.');
            }

            const fullPathToObjectsDirectory = ConfigurationService.resolveObjectsDirectoryPath(workspaceRoot);

            if ( !fs.existsSync(fullPathToObjectsDirectory) ) {
                throw new Error(`No objects directory found at "${fullPathToObjectsDirectory}". Check the "salesforceObjectsPath" value in treecipe.config.json, or re-run "Initiate Configuration File", and run the command again.`);
            }

            const packageDirectoryPath = PicklistDependencyTestService.resolveDefaultPackageDirectoryPath(workspaceRoot);
            const classesDirectoryPath = PicklistDependencyTestService.getClassesDirectoryPath(packageDirectoryPath);
            PicklistDependencyTestService.assertClassesDirectoryContainedInWorkspace(classesDirectoryPath, workspaceRoot);

            const writebackResult = this.buildPicklistDependencyWritebackResult(classesDirectoryPath, fullPathToObjectsDirectory);

            if ( !writebackResult ) {
                return;
            }

            const changeReport = PicklistDependencyMetadataWriterService.buildWritebackReport(writebackResult);

            if ( writebackResult.plans.length === 0 ) {

                /*
                    Nothing to write is a SUCCESS, not a failure, and the two reasons for it read
                    very differently to someone who just edited a spec expecting a change: either
                    the metadata already says what the Apex does, or every field that would have
                    changed was refused.
                */
                const nothingToWriteMessage = writebackResult.refusals.length > 0
                    ? `No field metadata was changed. ${writebackResult.refusals.length} field(s) were skipped -- see the report for why.`
                    : 'The picklist dependency metadata already matches the generated Apex specs. Nothing to update.';

                vscode.window.showInformationMessage(nothingToWriteMessage);
                VSCodeWorkspaceService.showPicklistDependencyCheckReport(changeReport);
                return;

            }

            const confirmedUpdate = await vscode.window.showWarningMessage(
                `Update ${writebackResult.plans.length} field metadata file(s) to match the generated Apex specs?\n\n${changeReport}`,
                { modal: true },
                UPDATE_METADATA_ACTION_LABEL
            );

            if ( confirmedUpdate !== UPDATE_METADATA_ACTION_LABEL ) {
                vscode.window.showInformationMessage('Picklist dependency metadata update cancelled. No files were changed.');
                return;
            }

            const writtenFilePaths = PicklistDependencyMetadataWriterService.writeFieldWritebackPlans(writebackResult.plans, fullPathToObjectsDirectory);

            VSCodeWorkspaceService.showPicklistDependencyCheckReport(changeReport);

            /*
                The working tree is now changed whatever happens next, so the offer says so. A
                writeback that produced a deployable change and then said nothing would leave the
                user unsure whether they still have to do something.
            */
            const deploySelection = await vscode.window.showInformationMessage(
                `Updated ${writtenFilePaths.length} field metadata file(s). These changes are in your working tree now. Deploy them to an org so the picklist dependency check can go green?`,
                DEPLOY_UPDATED_METADATA_ACTION_LABEL
            );

            if ( deploySelection !== DEPLOY_UPDATED_METADATA_ACTION_LABEL ) {
                vscode.window.showInformationMessage(`${writtenFilePaths.length} field metadata file(s) were updated and NOT deployed. Review the changes and deploy them when ready.`);
                return;
            }

            const targetOrgIdentifier = await this.promptForPicklistDependencyTargetOrg();
            if ( !targetOrgIdentifier ) {
                vscode.window.showInformationMessage(`The field metadata changes are still in your working tree and were not deployed.`);
                return;
            }

            await this.deployUpdatedPicklistDependencyMetadata(writtenFilePaths, targetOrgIdentifier);

        } catch(error) {

            const commandName = 'updatePicklistDependencyMetadata';
            ErrorHandlingService.handleCapturedError(error, commandName);

        }

    }

    /*
        Reads every generated per-object class, parses the specs back out, and resolves what each
        field file would become. Returns undefined when there is nothing to reconcile, having said
        why -- callers stop quietly rather than reporting a second time.
    */
    private buildPicklistDependencyWritebackResult(classesDirectoryPath: string, fullPathToObjectsDirectory: string) {

        if ( !fs.existsSync(classesDirectoryPath) ) {
            vscode.window.showInformationMessage(`No generated picklist dependency specs were found in "${classesDirectoryPath}". Run "Salesforce Treecipe: Generate Picklist Dependency Tests" first, then edit a spec to declare the dependency you intend.`);
            return undefined;
        }

        const perObjectClassFileNames = fs.readdirSync(classesDirectoryPath)
            .filter(fileName => PicklistDependencyTestService.isPerObjectSpecsClassFileName(fileName));

        if ( perObjectClassFileNames.length === 0 ) {
            vscode.window.showInformationMessage(`No generated picklist dependency spec classes were found in "${classesDirectoryPath}". Run "Salesforce Treecipe: Generate Picklist Dependency Tests" first.`);
            return undefined;
        }

        let specDetails: IPicklistDependencySpecDetail[] = [];

        perObjectClassFileNames.forEach(perObjectClassFileName => {

            const perObjectClassFilePath = path.join(classesDirectoryPath, perObjectClassFileName);
            const apexClassBody = fs.readFileSync(perObjectClassFilePath, 'utf-8');

            const parsedSpecDetails = PicklistDependencyTestService.parseSpecDetailsByApexClassBody(apexClassBody);

            /*
                A class that declares a factory call but yields no spec did not parse, and writeback
                must not treat that as "this object has no dependencies" -- it would silently skip
                fields the developer edited. Named so the user can look at the file.
            */
            if ( parsedSpecDetails.length === 0 && apexClassBody.includes('SDTPicklistDependencySpec.forField') ) {
                throw new Error(`"${perObjectClassFilePath}" contains picklist dependency specs that could not be parsed. Nothing was written. Check that its spec methods are unmodified Apex, or regenerate them with "Generate Picklist Dependency Tests".`);
            }

            specDetails = specDetails.concat(parsedSpecDetails);

        });

        if ( specDetails.length === 0 ) {
            vscode.window.showInformationMessage('The generated picklist dependency specs declare no field-level dependencies to write back.');
            return undefined;
        }

        const fieldFilePathsByFieldKey = this.buildFieldFilePathsByFieldKey(specDetails, fullPathToObjectsDirectory);

        return PicklistDependencyMetadataWriterService.buildWritebackResult(
            specDetails,
            fieldFilePathsByFieldKey,
            fieldFilePath => fs.readFileSync(fieldFilePath, 'utf-8')
        );

    }

    /*
        Keyed by OBJECT and field, never by field alone.

        A run reconciles every per-object spec class at once, and "Status__c" on Account and on Case
        are different fields with the same api name. Keyed by the bare name they collide, and one
        object's dependency metadata is written into the other object's file while its own is never
        written at all -- silently, because the report names what was planned rather than what landed.

        Both the CONTROLLING and the dependent field of each spec are mapped: writeback may add a
        controlling value to the controlling field's own file, so its path has to be resolvable too.
    */
    private buildFieldFilePathsByFieldKey(specDetails: IPicklistDependencySpecDetail[],
                                            fullPathToObjectsDirectory: string): Record<string, string> {

        let fieldFilePathsByFieldKey: Record<string, string> = Object.create(null);

        const mapFieldFilePath = (objectApiName: string, fieldApiName: string) => {

            const fieldFilePath = path.join(
                fullPathToObjectsDirectory, objectApiName, 'fields', `${fieldApiName}.field-meta.xml`
            );

            if ( fs.existsSync(fieldFilePath) ) {
                fieldFilePathsByFieldKey[PicklistDependencyMetadataWriterService.buildFieldKey(objectApiName, fieldApiName)] = fieldFilePath;
            }

        };

        specDetails.forEach(specDetail => {
            mapFieldFilePath(specDetail.objectApiName, specDetail.fieldApiName);
            mapFieldFilePath(specDetail.objectApiName, specDetail.controllingFieldApiName);
        });

        return fieldFilePathsByFieldKey;

    }

    private async deployUpdatedPicklistDependencyMetadata(writtenFilePaths: string[], targetOrgIdentifier: string) {

        const deploySummary = await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Update Picklist Dependency Metadata',
            cancellable: true
        }, async (progress, cancellationToken) => {

            const registerCancellation = (killChildProcess: () => void) => {
                cancellationToken.onCancellationRequested(() => killChildProcess());
            };

            progress.report({ message: `Deploying ${writtenFilePaths.length} field metadata file(s) to ${targetOrgIdentifier}...` });

            return await PicklistDependencyCheckService.deploySourcePaths(writtenFilePaths, targetOrgIdentifier, registerCancellation);

        });

        vscode.window.showInformationMessage(`${deploySummary} Run "Salesforce Treecipe: Run Picklist Dependency Check" to confirm the specs now pass.`);

    }

    async runPicklistDependencyCheck() {

        try {

            const workspaceRoot = VSCodeWorkspaceService.getWorkspaceRoot();
            if ( !workspaceRoot ) {
                throw new Error('There doesn\'t seem to be any folders or a workspace in this VSCode Window.');
            }

            const targetOrgIdentifier = await this.promptForPicklistDependencyTargetOrg();
            if ( !targetOrgIdentifier ) {
                return;
            }

            const packageDirectoryPath = PicklistDependencyTestService.resolveDefaultPackageDirectoryPath(workspaceRoot);
            const classesDirectoryPath = PicklistDependencyTestService.getClassesDirectoryPath(packageDirectoryPath);
            PicklistDependencyTestService.assertClassesDirectoryContainedInWorkspace(classesDirectoryPath, workspaceRoot);

            /*
                The check derives the same testSuites sibling to put the suite in the deploy, so the
                containment the generate command applies before WRITING there is applied here before
                the path is read and sent to an org.
            */
            PicklistDependencyTestService.assertTestSuitesDirectoryContainedInWorkspace(
                PicklistDependencyTestService.getTestSuitesDirectoryPath(classesDirectoryPath), workspaceRoot
            );

            await this.deployRunAndReportPicklistDependencyCheck(
                targetOrgIdentifier,
                workspaceRoot,
                classesDirectoryPath,
                false
            );

        } catch(error) {

            const commandName = 'runPicklistDependencyCheck';
            ErrorHandlingService.handleCapturedError(error, commandName);

        }

    }

    /*
        Opens the Recipe Cockpit, once the workspace has opted in to the preview, and loads the
        latest generated recipe run into it.

        The load is awaited here so a failure in it -- after the panel has shown it -- still reaches
        the report this raises, which is the one a user cannot diagnose a broken webview without.
        Runs chosen later from the panel's own selector report through the panel's handler.
    */
    // openOptions COMES FROM "Change record types" (#196), A FAILED INSERT'S "Open Troubleshooting" (#375), AND FROM ANY CALLER OF THE COMMAND ID, SO IT IS READ BY CHECKS THAT KEEP ONLY AN API NAME OR PLAIN FOLDER NAMES
    async openRecipeCockpit(workspaceState?: IRecipeCockpitWorkspaceState, openOptions?: unknown, globalState?: IRecipeCockpitWorkspaceState) {

        try {

            const recipeCockpitIsEnabled = await this.confirmRecipeCockpitPreviewEnabled();

            if ( !recipeCockpitIsEnabled ) {
                return;
            }

            await RecipeCockpitService.openRecipeCockpitPanel(VSCodeWorkspaceService.getWorkspaceRoot(), workspaceState,
                RecipeCockpitPanelPlace.readTroubleshootingFocusRequest(openOptions) ?? RecipeCockpitPanelPlace.readRecordTypesFocusRequest(openOptions),
                globalState);

        } catch(error) {

            const commandName = 'openRecipeCockpit';
            ErrorHandlingService.handleCapturedError(error, commandName);

        }

    }

    /*
        The cockpit's feature flag, and the one place it is turned on.

        This command is the whole gate, and it is a RUNTIME check rather than a palette "when"
        clause: hiding a command hides it from the palette and from nothing else -- a keybinding, a
        task or another extension can still execute it by id. Every later slice renders into the
        panel this returns false ahead of, so nothing downstream needs a flag check of its own:
        there is no model built, no message posted and no panel to act on until a reader has
        accepted the warning here.

        Nothing is written when the reader cancels. The flag is workspace-scoped, so opting in to
        the preview in one project says nothing about the next one.
    */
    private async confirmRecipeCockpitPreviewEnabled(): Promise<boolean> {

        /*
            No workspace, no cockpit -- the same guard the explorer command uses, and it comes
            FIRST rather than after the flag.

            The flag is WRITTEN at workspace scope but it is READ through the merged configuration
            (default < user < workspace), and it is contributed in package.json, so nothing stops a
            user setting it once at User scope. Checking the flag first would then answer true in a
            window with no folder open and hand back a cockpit with no recipe to traverse, no org
            artifacts to diff and no scope its opt-in was ever recorded at. Ordering the guard
            above the flag is what makes "no workspace, no cockpit" true for every reader rather
            than only for the ones who have not opted in yet.
        */
        if ( !VSCodeWorkspaceService.getWorkspaceRoot() ) {
            return false;
        }

        if ( ConfigurationService.getExtensionConfigValue('recipeCockpitEnabled') === true ) {
            return true;
        }

        /*
            Re-shown after the issue list is opened rather than treated as an answer.

            A VS Code dialog closes on whichever button is clicked, so opening the issues in a
            browser would otherwise END the command -- leaving the reader to re-run it to answer
            the question they just went away to research.
        */
        let previewWarningSelection = await this.showRecipeCockpitPreviewWarning();

        while ( previewWarningSelection === VIEW_RECIPE_COCKPIT_ISSUES_ACTION_LABEL ) {

            await vscode.env.openExternal(vscode.Uri.parse(RECIPE_COCKPIT_ISSUES_URL));
            previewWarningSelection = await this.showRecipeCockpitPreviewWarning();

        }

        if ( previewWarningSelection !== ENABLE_RECIPE_COCKPIT_ACTION_LABEL ) {
            // CANCELLED OR DISMISSED -- THE FLAG IS NOT WRITTEN AND NO PANEL IS OPENED
            return false;
        }

        /*
            The panel opens either way: the reader opted in, and a setting that could not be saved
            is not a reason to refuse them what they just asked for. What it does change is that
            this workspace will ask again, so it says so rather than letting the warning reappear
            next time looking like the first time.
        */
        const previewFlagWasSaved = await ConfigurationService.setExtensionConfigValue('recipeCockpitEnabled', true);

        if ( !previewFlagWasSaved ) {
            VSCodeWorkspaceService.showWarningMessage('The Recipe Cockpit is enabled for this session, but the preview setting could not be saved to this workspace -- you will be asked again next time.');
        }

        return true;

    }

    private async showRecipeCockpitPreviewWarning(): Promise<string | undefined> {

        return await vscode.window.showWarningMessage(
            RECIPE_COCKPIT_PREVIEW_WARNING_MESSAGE,
            { modal: true, detail: RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL },
            ENABLE_RECIPE_COCKPIT_ACTION_LABEL,
            VIEW_RECIPE_COCKPIT_ISSUES_ACTION_LABEL
        );

    }

    /*
        Renders the generated picklist dependency STRUCTURE in a webview panel, and nothing else.

        No check results are read here. The panel answers "which controlling value unlocks what",
        which the spec manifest alone describes -- whether the org still agrees with it is what "Run
        Picklist Dependency Check" is for, and that command reports its own outcome in its own
        output channel and report.

        A webview rather than a served page: the panel needs no port, no runtime dependency and no
        second process, and it inherits the user's theme for free. The content security policy below
        allows only the nonced inline style and script this extension emits, so the panel cannot
        reach the network even if a picklist value tried to make it.
    */
    async openPicklistDependencyExplorer() {

        try {

            const workspaceRoot = VSCodeWorkspaceService.getWorkspaceRoot();
            if ( !workspaceRoot ) {
                throw new Error('There doesn\'t seem to be any folders or a workspace in this VSCode Window.');
            }

            const fullPathToObjectsDirectory = ConfigurationService.resolveObjectsDirectoryPath(workspaceRoot);

            if ( !fs.existsSync(fullPathToObjectsDirectory) ) {
                throw new Error(`No objects directory found at "${fullPathToObjectsDirectory}". Check the "salesforceObjectsPath" value in treecipe.config.json, or re-run "Initiate Configuration File", and run the command again.`);
            }

            const specsFolderPath = path.join(workspaceRoot, ConfigurationService.getPicklistDependencySpecsFolderPath());

            /*
                The panel is opened BEFORE any of the work, and says what it is doing while the work
                happens.

                It used to be created only once a finished model existed, which meant every phase
                below -- the manifest parse most of all -- ran against a window showing nothing at
                all. Nothing here needs the model: the shell is static, so opening it first costs a
                document assignment and buys the whole load a place to report itself.
            */
            const explorerPanel = this.openPicklistDependencyExplorerShell();
            const explorerLoadStatusItem = VSCodeWorkspaceService.createStatusBarPhaseItem(
                ExtensionCommandService.buildPicklistDependencyExplorerStatusText(
                    PICKLIST_DEPENDENCY_EXPLORER_LOAD_PHASES.readingManifest
                )
            );

            try {

                await this.reportPicklistDependencyExplorerPhase(
                    explorerPanel,
                    explorerLoadStatusItem,
                    PICKLIST_DEPENDENCY_EXPLORER_LOAD_PHASES.readingManifest
                );

                /*
                    The manifest is read FIRST, and the source metadata is not walked at all when one
                    exists. That is the point of the artifact: the panel renders the specs that were
                    generated and run, rather than a second derivation from metadata that may have
                    moved since.
                */
                const manifestLoad = PicklistDependencyManifestService.loadManifest(specsFolderPath);

                if ( manifestLoad.state === 'loaded' && manifestLoad.manifest ) {

                    await this.reportPicklistDependencyExplorerPhase(
                        explorerPanel,
                        explorerLoadStatusItem,
                        PICKLIST_DEPENDENCY_EXPLORER_LOAD_PHASES.buildingView
                    );
                    const explorerViewModel = PicklistDependencyExplorerService.buildExplorerViewModelByManifest(
                        manifestLoad,
                        fullPathToObjectsDirectory,
                        workspaceRoot
                    );

                    // NOTHING FOLLOWS THE RENDER NOW, SO THE STATUS LINE CLEARS WITH IT
                    this.renderPicklistDependencyExplorerModel(explorerPanel, explorerViewModel, '');
                    return;

                }

                /*
                    No manifest, or one that could not be read. Both are reported with the generate
                    command named, and the metadata scan the panel used to do unconditionally is
                    offered as an EXPLICIT action rather than performed silently -- 3.1.0's "no setup
                    required" property is kept, and the message that offers the scan is where the
                    reader is told nothing has been generated for the rows it will produce.
                */
                const previewFromMetadataSelection = await vscode.window.showInformationMessage(
                    manifestLoad.message,
                    PREVIEW_FROM_METADATA_ACTION_LABEL
                );

                if ( previewFromMetadataSelection !== PREVIEW_FROM_METADATA_ACTION_LABEL ) {

                    /*
                        Declining leaves no panel, which is what it did before the shell was opened
                        up front -- a tab the reader just refused is clutter, and the message that
                        offered the scan already named the command that produces a manifest.

                        The panel is only on screen at all here for the manifest read, and a workspace
                        with no manifest fails that on the existsSync, so what is disposed is a panel
                        that was visible for a moment rather than one that showed anything.
                    */
                    explorerPanel.dispose();
                    return;

                }

                const objectsTargetUri = vscode.Uri.file(fullPathToObjectsDirectory);

                // THE PREVIEW READS THE SAME SPEC DETAILS THE GENERATE COMMAND DOES, SO IT NEEDS THE SAME GLOBAL VALUE SETS
                const isMissingGlobalValueSetsDirectoryWarningShown = false;
                const pathToSalesforceMetadataParentDirectory = ConfigurationService.resolveSalesforceMetadataParentPath(fullPathToObjectsDirectory, workspaceRoot);
                await GlobalValueSetSingleton.getInstance().initialize(pathToSalesforceMetadataParentDirectory, isMissingGlobalValueSetsDirectoryWarningShown);

                /*
                    Walking a real org's objects directory parses every field file and takes seconds.
                    It reports into the same panel banner and status bar entry as every other phase
                    rather than into a notification of its own -- the panel is open and in front of
                    the reader by this point, which was not true when this branch was written.
                */
                await this.reportPicklistDependencyExplorerPhase(
                    explorerPanel,
                    explorerLoadStatusItem,
                    PICKLIST_DEPENDENCY_EXPLORER_LOAD_PHASES.scanningMetadata
                );
                const collectionResult = await PicklistDependencyTestService.collectSpecDetailsByObjectsDirectory(objectsTargetUri);

                // THE SCAN TAKES SECONDS, AND A TAB CLOSED ACROSS IT LEAVES NOTHING TO RENDER INTO
                if ( !ExtensionCommandService.isPicklistDependencyExplorerPanelLive(explorerPanel) ) {
                    return;
                }

                await this.reportPicklistDependencyExplorerPhase(
                    explorerPanel,
                    explorerLoadStatusItem,
                    PICKLIST_DEPENDENCY_EXPLORER_LOAD_PHASES.buildingView
                );

                const previewContext = PicklistDependencyExplorerService.buildMetadataPreviewContext(manifestLoad);
                previewContext.skippedFields = collectionResult.skippedFields;

                const previewViewModel = PicklistDependencyExplorerService.buildExplorerViewModel(
                    fullPathToObjectsDirectory,
                    collectionResult.specDetails,
                    collectionResult.skippedFieldWarnings,
                    collectionResult.recordTypeSpecDetails,
                    previewContext
                );

                // NOTHING FOLLOWS THE RENDER, SO THE STATUS LINE CLEARS WITH IT
                this.renderPicklistDependencyExplorerModel(explorerPanel, previewViewModel, '');

            } finally {
                explorerLoadStatusItem.dispose();
            }

        } catch(error) {

            /*
                The panel opens before the work now, so a failure has somewhere visible to land: a
                panel left showing the phase it died in would report a load still in progress
                forever. The notification the handler raises stays the primary report -- this is the
                same message put where the reader is already looking.
            */
            this.failPicklistDependencyExplorerLoad(
                ExtensionCommandService.picklistDependencyExplorerPanel,
                `The Picklist Dependency Explorer could not finish loading: ${error?.message ?? error}`
            );

            const commandName = 'openPicklistDependencyExplorer';
            ErrorHandlingService.handleCapturedError(error, commandName);

        }

    }

    /*
        One panel for the whole window, reused across invocations.

        Creating a new panel each time stacked a duplicate tab per run, and every one of them held
        its own parsed copy of the model alive. The reference is cleared in onDidDispose so a closed
        panel is not revealed after the fact.
    */
    private static picklistDependencyExplorerPanel: vscode.WebviewPanel | undefined;

    /*
        The message listener registered for the panel. One per panel rather than one per render: the
        allow-lists it checks against live in the render state below and are replaced whenever a
        model is rendered, so the listener always answers from the model currently on screen without
        being torn down and rebuilt to say so.
    */
    private static picklistDependencyExplorerMessageSubscription: vscode.Disposable | undefined;

    /*
        Everything the panel needs to be restored from, held by the host.

        The panel is not retained when hidden, so revealing it reloads the document and it asks for
        its content again. Answering from here is what makes a reveal cost a postMessage rather than
        a re-read of the manifest and a rebuild of the model.
    */
    private static picklistDependencyExplorerRenderMessage: IPicklistDependencyExplorerRenderMessage | undefined;
    private static picklistDependencyExplorerLoadPhaseMessage: string = '';

    /*
        Whether the panel has announced it is listening.

        Every host message is STORED first and posted only once this is true. A webview that has not
        finished loading drops what is posted to it, and the panel is created before any of the work,
        so the early phases are always posted into that window -- storing them means the handshake
        replays them rather than the reader losing the first thing the panel had to say.

        It is also what keeps the protocol idempotent: without it the eager post and the handshake
        replay both deliver, and the panel renders the whole model twice.
    */
    private static picklistDependencyExplorerIsPanelReady: boolean = false;

    // A FAILURE IS REPLAYED AS A FAILURE, NOT AS THE PHASE IT DIED IN -- SEE failPicklistDependencyExplorerLoad
    private static picklistDependencyExplorerLoadFailedMessage: IPicklistDependencyExplorerLoadFailedMessage | undefined;

    /*
        Whether the panel told us it could not draw the model it was given.

        A post that succeeds only says the message left the host; the panel's own acknowledgement is
        what distinguishes a model SENT from something on screen. Tracked as the FAILURE rather than
        as the success so its default cannot wedge anything: a panel that never speaks is treated as
        having drawn, which is what it did for every version before it could say otherwise.
    */
    private static picklistDependencyExplorerIsPanelRenderFailed: boolean = false;

    // ONE NOTIFICATION PER DISTINCT PANEL FAILURE -- SEE THE renderFailed HANDLER
    private static picklistDependencyExplorerReportedFailureDescriptions: Set<string> = new Set();

    /*
        One allow-list per panel command, each built from the model currently rendered.

        Both of them match the posted value against what the model NAMES rather than validating it
        as a path, so a message arriving from anywhere else cannot make the extension host open an
        arbitrary file on the user's disk or put arbitrary text on the clipboard.

        There were four. The two keyed on a file AND an Apex method together -- the generated spec
        class and the run report -- went with the buttons that addressed them, and the model no
        longer carries a path for either. An action added back here needs its own list built the
        same way; a handler that validates a posted path instead of matching it is the shape this
        deliberately does not have.

        They start EMPTY and are only filled when a model is rendered. The panel now exists before
        any model does, and in that window every action is refused -- there is nothing on screen for
        one to have come from.
    */
    private static picklistDependencyExplorerRevealableSourceFilePaths: Set<string> = new Set();
    private static picklistDependencyExplorerCopyableCombinationKeys: Set<string> = new Set();

    /*
        Opens (or reveals) the panel with its static shell, before any of the load has run.

        Re-running the command resets the shell and the render state: the previous model is no longer
        what the workspace holds, and leaving it on screen under a fresh load's status line would
        have the panel showing one org's structure while reporting another's progress.
    */
    private openPicklistDependencyExplorerShell(): vscode.WebviewPanel {

        const existingExplorerPanel = ExtensionCommandService.picklistDependencyExplorerPanel;

        const explorerPanel = existingExplorerPanel
            ?? vscode.window.createWebviewPanel(
                PICKLIST_DEPENDENCY_EXPLORER_VIEW_TYPE,
                'Picklist Dependency Explorer',
                vscode.ViewColumn.One,
                /*
                    localResourceRoots is set EMPTY rather than omitted. Omitting it does not deny
                    the grant -- VS Code then defaults to the extension directory plus every open
                    workspace folder. The panel loads no file of any kind: its shell is inline and
                    its model arrives over postMessage, and enableScripts is what the nonced inline
                    script requires rather than a resource grant.

                    retainContextWhenHidden is deliberately NOT set: the panel's state is entirely
                    derived from the model, so a hidden panel costs nothing to rebuild -- the host
                    holds the model and re-posts it on the reload a reveal triggers -- and holding a
                    full DOM per hidden tab is what VS Code warns against.
                */
                { enableScripts: true, localResourceRoots: [] }
            );

        ExtensionCommandService.picklistDependencyExplorerPanel = explorerPanel;
        ExtensionCommandService.picklistDependencyExplorerRenderMessage = undefined;
        ExtensionCommandService.picklistDependencyExplorerLoadFailedMessage = undefined;
        ExtensionCommandService.picklistDependencyExplorerLoadPhaseMessage = '';
        ExtensionCommandService.picklistDependencyExplorerIsPanelReady = false;
        ExtensionCommandService.picklistDependencyExplorerIsPanelRenderFailed = false;
        ExtensionCommandService.picklistDependencyExplorerReportedFailureDescriptions = new Set();
        ExtensionCommandService.picklistDependencyExplorerRevealableSourceFilePaths = new Set();
        ExtensionCommandService.picklistDependencyExplorerCopyableCombinationKeys = new Set();

        if ( !existingExplorerPanel ) {

            explorerPanel.onDidDispose(() => {
                ExtensionCommandService.picklistDependencyExplorerMessageSubscription?.dispose();
                ExtensionCommandService.picklistDependencyExplorerMessageSubscription = undefined;
                ExtensionCommandService.picklistDependencyExplorerPanel = undefined;
                ExtensionCommandService.picklistDependencyExplorerRenderMessage = undefined;
                ExtensionCommandService.picklistDependencyExplorerLoadFailedMessage = undefined;
                ExtensionCommandService.picklistDependencyExplorerIsPanelReady = false;
                ExtensionCommandService.picklistDependencyExplorerIsPanelRenderFailed = false;
                ExtensionCommandService.picklistDependencyExplorerReportedFailureDescriptions = new Set();
                ExtensionCommandService.picklistDependencyExplorerRevealableSourceFilePaths = new Set();
                ExtensionCommandService.picklistDependencyExplorerCopyableCombinationKeys = new Set();
            });

        }

        const nonce = PicklistDependencyExplorerService.buildNonce();
        explorerPanel.webview.html = PicklistDependencyExplorerService.buildWebviewShellHtml(nonce);

        this.registerPicklistDependencyExplorerMessageSubscription(explorerPanel);

        explorerPanel.reveal(vscode.ViewColumn.One);

        return explorerPanel;

    }

    /*
        Posts to the panel only once it has said it is listening; everything is stored either way.

        The one place that decides this, so no post site has to remember the rule.
    */
    private static postToPicklistDependencyExplorerPanel(explorerPanel: vscode.WebviewPanel,
                                                            hostMessage: PicklistDependencyExplorerHostMessage) {

        if ( !ExtensionCommandService.isPicklistDependencyExplorerPanelLive(explorerPanel) ) {
            return;
        }

        if ( !ExtensionCommandService.picklistDependencyExplorerIsPanelReady ) {
            return;
        }

        explorerPanel.webview.postMessage(hostMessage);

    }

    /*
        Whether the panel this load is reporting into is still the panel the window has.

        onDidDispose clears the reference, so a tab closed mid-load stops matching -- and the load,
        which now has awaits in it and so can outlive the tab, has something to check. Posting to a
        disposed webview throws, and that throw would reach the error handler and offer the user a
        "report this to GitHub" dialog for the ordinary act of closing a tab.
    */
    private static isPicklistDependencyExplorerPanelLive(explorerPanel: vscode.WebviewPanel): boolean {

        return ExtensionCommandService.picklistDependencyExplorerPanel === explorerPanel;

    }

    // ONE FORMAT FOR THE STATUS BAR PHASE, SO THE ITEM READS THE SAME WHEN IT IS CREATED AS WHEN IT IS UPDATED
    private static buildPicklistDependencyExplorerStatusText(phaseMessage: string): string {

        return `$(sync~spin) Explorer: ${phaseMessage}`;

    }

    /*
        Hands the extension host's event loop back a turn.

        Without this the whole open is ONE synchronous turn: VS Code batches webview posts and status
        bar writes and flushes them when the turn ends, so every phase this command reports would
        arrive at once, after the work they describe had already finished. The panel would open and
        narrate nothing. It is also what lets the panel's "ready" be received while the load is still
        running, rather than only after it.
    */
    private static async yieldToExtensionHost(): Promise<void> {

        return new Promise<void>(resolveYield => setImmediate(resolveYield));

    }

    // THE CURRENT PHASE, IN THE PANEL AND IN THE STATUS BAR, SO IT IS LEGIBLE WHETHER OR NOT THE PANEL HAS FOCUS
    private async reportPicklistDependencyExplorerPhase(explorerPanel: vscode.WebviewPanel,
                                                    explorerLoadStatusItem: vscode.StatusBarItem,
                                                    phaseMessage: string) {

        ExtensionCommandService.picklistDependencyExplorerLoadPhaseMessage = phaseMessage;
        explorerLoadStatusItem.text = ExtensionCommandService.buildPicklistDependencyExplorerStatusText(phaseMessage);

        const loadPhaseMessage: IPicklistDependencyExplorerLoadPhaseMessage = { command: 'loadPhase', message: phaseMessage };
        ExtensionCommandService.postToPicklistDependencyExplorerPanel(explorerPanel, loadPhaseMessage);

        await ExtensionCommandService.yieldToExtensionHost();

    }

    /*
        Hands the panel a model to draw, and rebuilds the allow-lists from it in the same step.

        The two belong together: a model on screen whose targets are not in the allow-lists has
        buttons that silently do nothing, and allow-lists outliving the model they came from is the
        stale-permission bug the per-render listener used to prevent.
    */
    private renderPicklistDependencyExplorerModel(explorerPanel: vscode.WebviewPanel,
                                                    explorerViewModel: IPicklistDependencyExplorerViewModel,
                                                    remainingPhaseMessage: string) {

        if ( !ExtensionCommandService.isPicklistDependencyExplorerPanelLive(explorerPanel) ) {
            return;
        }

        const renderMessage = PicklistDependencyExplorerService.buildRenderModelMessage(explorerViewModel, remainingPhaseMessage);

        ExtensionCommandService.picklistDependencyExplorerRenderMessage = renderMessage;
        ExtensionCommandService.picklistDependencyExplorerLoadPhaseMessage = remainingPhaseMessage;
        ExtensionCommandService.picklistDependencyExplorerReportedFailureDescriptions = new Set();

        ExtensionCommandService.picklistDependencyExplorerRevealableSourceFilePaths =
            new Set(PicklistDependencyExplorerService.collectSourceFilePaths(explorerViewModel));
        ExtensionCommandService.picklistDependencyExplorerCopyableCombinationKeys =
            new Set(PicklistDependencyExplorerService.collectCombinationKeys(explorerViewModel));

        ExtensionCommandService.postToPicklistDependencyExplorerPanel(explorerPanel, renderMessage);

    }

    // WHY THE PANEL IS SHOWING NOTHING, IN THE PANEL ITSELF -- A LOAD THAT ENDED HAS TO STOP LOOKING LIKE ONE STILL RUNNING
    private failPicklistDependencyExplorerLoad(explorerPanel: vscode.WebviewPanel | undefined, failureMessage: string) {

        if ( !explorerPanel ) {
            return;
        }

        ExtensionCommandService.picklistDependencyExplorerLoadPhaseMessage = failureMessage;

        /*
            Held as a FAILURE rather than as a phase line, so a reveal after the load died comes back
            saying it died. Replaying it as a phase would have the panel report a load still running
            that nothing is going to finish.
        */
        const loadFailedMessage: IPicklistDependencyExplorerLoadFailedMessage = { command: 'loadFailed', message: failureMessage };
        ExtensionCommandService.picklistDependencyExplorerLoadFailedMessage = loadFailedMessage;

        ExtensionCommandService.postToPicklistDependencyExplorerPanel(explorerPanel, loadFailedMessage);

    }

    private registerPicklistDependencyExplorerMessageSubscription(explorerPanel: vscode.WebviewPanel) {

        ExtensionCommandService.picklistDependencyExplorerMessageSubscription?.dispose();

        ExtensionCommandService.picklistDependencyExplorerMessageSubscription = explorerPanel.webview.onDidReceiveMessage(async (panelMessage: IPicklistDependencyExplorerPanelMessage) => {

            /*
                The panel announcing it has loaded -- on first open, and again on every reveal after
                it was hidden, because the document is rebuilt each time. Everything the host holds
                is replayed in the order it was first sent, so the panel comes back in the state it
                was in rather than in the state a fresh load would leave it.
            */
            if ( panelMessage?.command === 'ready' ) {

                ExtensionCommandService.picklistDependencyExplorerIsPanelReady = true;

                const renderMessage = ExtensionCommandService.picklistDependencyExplorerRenderMessage;

                if ( renderMessage ) {
                    explorerPanel.webview.postMessage(renderMessage);
                }

                /*
                    A failure outranks both. It is replayed even when a model was rendered first --
                    the structure on screen is still worth showing, and the reader still has to be
                    told the load behind it did not finish.
                */
                const loadFailedMessage = ExtensionCommandService.picklistDependencyExplorerLoadFailedMessage;

                if ( loadFailedMessage ) {
                    explorerPanel.webview.postMessage(loadFailedMessage);
                    return;
                }

                /*
                    No answer and no failure, so the phase line is replayed instead -- a reveal in the
                    middle of a load has to come back still saying what it is waiting for. A render
                    message carries its own trailing phase, so this is only for the window before one.
                */
                if ( !renderMessage && ExtensionCommandService.picklistDependencyExplorerLoadPhaseMessage ) {

                    const loadPhaseMessage: IPicklistDependencyExplorerLoadPhaseMessage = {
                        command: 'loadPhase',
                        message: ExtensionCommandService.picklistDependencyExplorerLoadPhaseMessage
                    };
                    explorerPanel.webview.postMessage(loadPhaseMessage);

                }

                return;

            }

            /*
                The panel telling the host it could not draw the model it was given.

                Without this the failure has no reader: a webview exception never reaches the
                extension host, so a panel that threw mid-render used to leave the host believing the
                load finished. Routed through the same error handler as a host-side failure so it
                reaches the same report, rather than inventing a second way to tell the user.
            */
            if ( panelMessage?.command === 'renderFailed' ) {

                // ONLY FROM A PANEL THAT WAS ACTUALLY GIVEN SOMETHING TO DRAW
                if ( !ExtensionCommandService.picklistDependencyExplorerRenderMessage ) {
                    return;
                }

                const panelFailureDescription = panelMessage.message ?? 'unknown error';

                /*
                    Reported ONCE per distinct failure.

                    The panel's error listener fires per uncaught error, and the events it covers
                    repeat: a throw in the filter's input handler fires on every keystroke. Without
                    this, a twenty character search puts twenty modal error notifications in front of
                    a reader who has already been told.
                */
                if ( ExtensionCommandService.picklistDependencyExplorerReportedFailureDescriptions.has(panelFailureDescription) ) {
                    return;
                }

                ExtensionCommandService.picklistDependencyExplorerReportedFailureDescriptions.add(panelFailureDescription);

                /*
                    Only a failure to DRAW invalidates the panel. A handler that threw after the rows
                    were on screen leaves them there and readable, and treating that as a dead panel
                    would refuse an action addressing a row the reader is looking at.
                */
                if ( panelMessage.phase !== 'runtime' ) {

                    ExtensionCommandService.picklistDependencyExplorerIsPanelRenderFailed = true;

                    /*
                        The allow-lists go with it. They were built from a model that is NOT on
                        screen, so every action they authorise addresses a row the reader cannot see
                        -- the same reason they start empty before the first render.
                    */
                    ExtensionCommandService.picklistDependencyExplorerRevealableSourceFilePaths = new Set();
                    ExtensionCommandService.picklistDependencyExplorerCopyableCombinationKeys = new Set();

                }

                const renderFailureError = new Error(
                    `The Picklist Dependency Explorer panel could not render the dependency view: ${panelFailureDescription}`
                );
                renderFailureError.stack = panelMessage.stack || renderFailureError.stack;

                ErrorHandlingService.handleCapturedError(renderFailureError, 'openPicklistDependencyExplorer');

                return;

            }

            /*
                The panel confirming it drew what it was given.

                This is what CLEARS a previous failure -- posting a new model does not, because a
                post only says the message left the host. Gated the same way, so an ack cannot
                precede a model.
            */
            if ( panelMessage?.command === 'rendered' ) {

                if ( !ExtensionCommandService.picklistDependencyExplorerRenderMessage ) {
                    return;
                }

                ExtensionCommandService.picklistDependencyExplorerIsPanelRenderFailed = false;

                return;

            }

            if ( panelMessage?.command === 'revealFieldSource' && panelMessage.sourceFilePath ) {

                if ( !ExtensionCommandService.picklistDependencyExplorerRevealableSourceFilePaths.has(panelMessage.sourceFilePath) ) {
                    return;
                }

                if ( !fs.existsSync(panelMessage.sourceFilePath) ) {
                    VSCodeWorkspaceService.showWarningMessage(`The field metadata file "${panelMessage.sourceFilePath}" no longer exists. Re-open the explorer to rebuild it from the current metadata.`);
                    return;
                }

                const fieldSourceUri = vscode.Uri.file(panelMessage.sourceFilePath);
                await vscode.commands.executeCommand('revealInExplorer', fieldSourceUri);
                await VSCodeWorkspaceService.openFileInEditor(panelMessage.sourceFilePath);

                return;

            }

            if ( panelMessage?.command === 'copyCombinationReference' && panelMessage.combinationKey ) {

                if ( !ExtensionCommandService.picklistDependencyExplorerCopyableCombinationKeys.has(panelMessage.combinationKey) ) {
                    return;
                }

                await VSCodeWorkspaceService.copyTextToClipboard(panelMessage.combinationKey);
                VSCodeWorkspaceService.showInformationMessage(`Copied "${panelMessage.combinationKey}". Paste it into the explorer's find box to come back to this combination.`);

            }

        });

    }

    /*
        preselectedDataSetDirectoryPath is how the Recipe Cockpit's Insert… hands over the folder the
        reader chose there; the palette passes nothing and still gets the folder picker. The command
        is registered by id, so anything can execute it with an argument: a pre-selected folder is
        used only when it is an existing directory inside the workspace, and refused with a warning
        otherwise rather than falling back to the picker the caller meant to skip.
    */
    async insertDataSetBySelectedDirectory(preselectedDataSetDirectoryPath?: string) {

        try {

            let selectedDataSetFullDirectoryPath: string;

            if ( preselectedDataSetDirectoryPath !== undefined ) {

                const workspaceRoot = VSCodeWorkspaceService.getWorkspaceRoot();
                const isUsableDataSetDirectory = typeof preselectedDataSetDirectoryPath === 'string'
                                                    && !!workspaceRoot
                                                    && SfdxProjectService.isExistingDirectory(preselectedDataSetDirectoryPath)
                                                    && SfdxProjectService.isPathContainedInWorkspace(path.resolve(preselectedDataSetDirectoryPath), path.resolve(workspaceRoot));

                if ( !isUsableDataSetDirectory ) {
                    VSCodeWorkspaceService.showWarningMessage('The data set folder to insert is not a folder in this workspace, so nothing was inserted.');
                    return;
                }

                selectedDataSetFullDirectoryPath = preselectedDataSetDirectoryPath;

            } else {

                const selectedDataSetDirectoryToInsert:vscode.QuickPickItem = await CollectionsApiService.promptForDataSetObjectsPathVSCodeQuickItems();

                if (!selectedDataSetDirectoryToInsert) {
                    return;
                }

                selectedDataSetFullDirectoryPath = selectedDataSetDirectoryToInsert.detail;

            }

            const targetOrgDetail = await CollectionsApiService.getExpectedSalesforceOrgToInsertAgainst();
            if (!targetOrgDetail) {
                return;
            }

            // THE ORG IS ASKED WHAT IT IS ON THE CONNECTION THE INSERT WILL USE, BEFORE ANYTHING ELSE IS SENT ON IT
            const aliasAuthenticationConnection = await CollectionsApiService.getConnectionFromAlias(targetOrgDetail.username);
            const orgTypeDetail = await SalesforceOrgService.queryOrganizationType(SalesforceOrgService.toQuerySource(aliasAuthenticationConnection));

            if ( !SalesforceOrgService.isOrgTypeAllowedForDataSetInsert(orgTypeDetail) ) {
                VSCodeWorkspaceService.showWarningMessage(ExtensionCommandService.buildRefusedInsertOrgMessage(targetOrgDetail, orgTypeDetail));
                return;
            }

            const allOrNoneSelection:boolean = await CollectionsApiService.promptForAllOrNoneInsertDecision();
            if (allOrNoneSelection === undefined) {
                return;
            }

            await CollectionsApiService.insertDataSetFolderIntoOrg(selectedDataSetFullDirectoryPath, aliasAuthenticationConnection, allOrNoneSelection, {
                orgUsername: targetOrgDetail.username,
                orgAlias: targetOrgDetail.alias
            });

        } catch(error) {

            const commandName = 'insertDataSetBySelectedDirectory';
            ErrorHandlingService.handleCapturedError(error, commandName);

        }
        
    }

    // EACH NAME AND THE ORG'S OWN TYPE ESCAPED ON ITS OWN: ALL OF THEM CAME FROM OUTSIDE THE EXTENSION
    static buildRefusedInsertOrgMessage(orgDetail: IAuthenticatedOrgDetail, orgTypeDetail: IOrgTypeDetail | undefined): string {

        const orgLabel = orgDetail.alias
            ? `${RecipeYamlScalar.escapeForNotification(orgDetail.alias)} (${RecipeYamlScalar.escapeForNotification(orgDetail.username)})`
            : RecipeYamlScalar.escapeForNotification(orgDetail.username);
        const orgTypeLabel = RecipeYamlScalar.escapeForNotification(SalesforceOrgService.buildOrgTypeLabel(orgTypeDetail));

        return `Nothing was inserted into ${orgLabel} (${orgTypeLabel}). Insert Data Set by Directory inserts only into a sandbox, a scratch org or a Developer Edition org.`;

    }

    async changeFakerImplementationService() {

        try {

            let selectedDataFakerService = await VSCodeWorkspaceService.promptForFakerServiceImplementation();
            await ConfigurationService.setExtensionConfigValue('selectedFakerService', selectedDataFakerService);
            
            const existingTreecipeConfigDetail:TreecipeConfigDetail = ConfigurationService.getTreecipeConfigurationDetail();
            existingTreecipeConfigDetail.dataFakerService = selectedDataFakerService;
            await ConfigurationService.updateTreecipeConfigFile(existingTreecipeConfigDetail);
            
        } catch(error) {

            const commandName = 'changeFakerImplementationService';
            ErrorHandlingService.handleCapturedError(error, commandName);

        }

       

	}

}
