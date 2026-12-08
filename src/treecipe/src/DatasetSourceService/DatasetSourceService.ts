import * as fs from 'fs';
import * as path from 'path';

export const DATASET_SOURCE_FILE_NAME = 'datasetSource.json';

export const DATASET_SOURCE_SCHEMA_VERSION = 1;

const BASE_ARTIFACT_FILES_FOLDER_NAME = 'BaseArtifactFiles';

// SalesforceApiName.pattern, repeated so this service keeps importing only fs and path; a test holds the two equal
export const DATASET_SOURCE_API_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;

// THE MOST A recordTypesByObject TAG MAY NAME (#621): ONE GENERATE TICKS A FEW PER OBJECT, SO ANYTHING NEAR THESE WAS NOT WRITTEN BY RUN FAKER
export const DATASET_SOURCE_MAX_RECORD_TYPE_OBJECTS = 100;
export const DATASET_SOURCE_MAX_RECORD_TYPES_PER_OBJECT = 200;

// ConfigurationService.getDatasetFilesForCollectionsApiFolderName, repeated so this service keeps importing only fs and path
export const DATASET_COLLECTIONS_API_FOLDER_NAME = 'DatasetFilesForCollectionsApi';

const COLLECTIONS_API_FILE_NAME_PATTERN = /^collectionsApi-(.+)\.json$/;

const ORIGINAL_RECIPE_FILE_PREFIX = 'originalRecipe-';

const ORIGINAL_WRAPPER_FILE_PREFIX = 'originalTreecipeWrapper-treecipeObjectsWrapper-';

const TIMESTAMP_PATTERN_SOURCE = '\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}';

/*
    A data set folder is "dataset-<ts>" or "dataset-fakerjs-<ts>", and since two runs in the same
    second no longer collide, optionally "-<n>" after it. The suffix starts at 2: the first folder
    for a second keeps the plain name every existing data set already has.
*/
const DATASET_FOLDER_NAME_PATTERN = new RegExp(`^dataset-(?:(fakerjs)-)?(${TIMESTAMP_PATTERN_SOURCE})(?:-([2-9]|[1-9]\\d+))?$`);

/*
    A data set the Treecipe Adapter wrote (#448): "<source name>-adapted-<yyyyMMdd-HHmmss>", in UTC,
    with the same "-<n>" suffix. The source name is the data set or tree folder it adapted, so it is
    any plain name; the timestamp is read back in the form the other data sets carry.
*/
const ADAPTED_DATASET_FOLDER_NAME_PATTERN = /^(.+)-adapted-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-([2-9]|[1-9]\d+))?$/;

export const DATASET_ADAPTED_NAME_MARKER = '-adapted-';

const RECIPE_RUN_FOLDER_NAME_PATTERN = new RegExp(`^recipe(?:-fakerjs)?-${TIMESTAMP_PATTERN_SOURCE}$`);

const LEGACY_WRAPPER_FILE_NAME_PATTERN = new RegExp(`^${ORIGINAL_WRAPPER_FILE_PREFIX}(${TIMESTAMP_PATTERN_SOURCE})\\.json$`);

const LEGACY_RECIPE_FILE_NAME_PATTERN = new RegExp(`^${ORIGINAL_RECIPE_FILE_PREFIX}(recipe(?:-fakerjs)?)--(.+)-(${TIMESTAMP_PATTERN_SOURCE})\\.ya?ml$`);

export type DatasetSourceFakerService = 'faker-js' | 'snowfakery';

export type DatasetSourceStatus = 'linked' | 'unreadable' | 'absent' | 'unknown';

export type DatasetSourceOrigin = 'runFaker' | 'createInOrg' | 'adapt';

export type LookupParentRecord = 'random' | 'blank' | string[];

/*
    A file an Adapter run left in the tree folder's RunArtifacts (#810), by the folder kind it is in
    and its NAME, never a path: an update's snapshot and results, an insert's results per object.
    The reader resolves each against the tree folder and holds it to the workspace.
*/
export type DatasetSourceAdapterRunFileKind = 'UpdateAttempts' | 'InsertAttempts';

export interface IDatasetSourceAdapterRunFile {
    kind: DatasetSourceAdapterRunFileKind;
    fileName: string;
}

const ADAPTER_RUN_FILE_KINDS: readonly DatasetSourceAdapterRunFileKind[] = ['UpdateAttempts', 'InsertAttempts'];
const ADAPTER_RUN_FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,199}$/;
// A PREREQUISITE RUN WRITES ONE RESULTS FILE PER OBJECT OF ITS CHAIN; A LIST PAST THIS WAS NOT WRITTEN BY THE ADAPTER
export const DATASET_SOURCE_MAX_ADAPTER_RUN_FILES = 100;

// ONE FIELD AN ADAPT RUN WROTE (#448); isOrgOnly WHEN ONLY THE ORG HELD IT (#446)
export interface IDatasetSourceAdaptedField {
    fieldApiName: string;
    isOrgOnly?: true;
}

/*
    What the Treecipe Adapter did (#448), present exactly when the origin is "adapt": the parent the
    load started from and its WHERE as typed, the org the records were read from and written to, the
    fields it updated by object, the objects it added and the Ids it inserted, and the adapted recipe
    it wrote beside the original (null when none could be written).
*/
export interface IDatasetSourceAdaptation {
    parentObjectApiName: string;
    whereText: string;
    orgUsername: string;
    updatedFieldsByObject: Record<string, IDatasetSourceAdaptedField[]>;
    addedObjectApiNames: string[];
    insertedRecordIdsByObject: Record<string, string[]>;
    adaptedRecipeFileName: string | null;
    // THE ROOT OBJECT OF THE BRANCH WHOSE PARENT QUERY THE LOAD USED (#810); ABSENT WHEN THE LOAD CAME FROM NO BRANCH
    branchRootObjectApiName?: string;
    // THE RUN'S OWN FILES (#810); ABSENT ON A FILE WRITTEN BEFORE THEM
    runFiles?: IDatasetSourceAdapterRunFile[];
}

/*
    origin "createInOrg" is a data set the Recipe Cockpit's Create made and INSERTED (#180): it also
    names the org (by username), the one object created, and the Ids the insert returned. Those three
    are present exactly when the origin is createInOrg.
*/
export interface IDatasetSource {
    schemaVersion: 1;
    origin: DatasetSourceOrigin;
    recipeRunFolderName: string | null;
    recipeTreeFolderName: string | null;
    recipeFileName: string;
    fakerService: DatasetSourceFakerService;
    generatedAt: string;
    recordCountsByObject: Record<string, number>;
    orgUsername?: string;
    createdObjectApiName?: string;
    createdRecordIds?: string[];
    /*
        createInOrg only (#254): what each lookup of the created records was given -- "random",
        "blank", or the parent Ids the reader chose, in the order they were assigned round-robin.
        Absent on a file written before it, and read back with no prototype.
    */
    lookupParentsByField?: Record<string, LookupParentRecord>;
    // THE OBJECTS THE RECIPE COCKPIT LEFT OUT OF THE RUN (#219); ABSENT WHEN NOTHING WAS
    excludedObjectApiNames?: string[];
    // THE FIELDS THE RECIPE COCKPIT UNTICKED (#220), BY OBJECT; ABSENT WHEN NOTHING WAS. READ BACK WITH NO PROTOTYPE
    excludedFieldApiNamesByObject?: Record<string, string[]>;
    // THE RECORD COUNTS THE RECIPE COCKPIT SET (#255), BY OBJECT; ABSENT WHEN NONE WAS. A NESTED FRIEND'S IS PER PARENT RECORD. READ BACK WITH NO PROTOTYPE
    objectCountsByObject?: Record<string, number>;
    // THE VALUES THE RECIPE COCKPIT FIXED (#262), BY OBJECT THEN FIELD; ABSENT WHEN NONE WAS. READ BACK WITH NO PROTOTYPE
    fixedValuesByObject?: Record<string, Record<string, string>>;
    // THE FAKER CONSTRAINTS THE RECIPE COCKPIT SET (#323), BY OBJECT THEN FIELD, EACH BOUND AS TYPED; ABSENT WHEN NONE WAS. READ BACK WITH NO PROTOTYPE
    constraintsByObject?: Record<string, Record<string, IDatasetSourceFieldConstraint>>;
    // THE FIELDS WHOSE VALIDATION RULES THE RECIPE COCKPIT SWITCHED OFF (#325), BY OBJECT; ABSENT WHEN NONE WAS. READ BACK WITH NO PROTOTYPE
    validationRulesOffByObject?: Record<string, string[]>;
    // THE RECORD TYPES THE RECORDS CARRY (#621), UNLESS ONLY THE DEFAULT OF AN OBJECT WITH SEVERAL, BY OBJECT, DEVELOPER NAMES IN BLOCK ORDER; ABSENT WHEN NONE IS. READ BACK WITH NO PROTOTYPE
    recordTypesByObject?: Record<string, string[]>;
    adaptation?: IDatasetSourceAdaptation;
}

// A FIELD'S BOUNDS AS THE READER TYPED THEM (#323); AN ABSENT ONE WAS THE DEFAULT
export interface IDatasetSourceFieldConstraint {
    min?: string;
    max?: string;
}

export interface IRecipeSourceNames {
    recipeRunFolderName: string | null;
    recipeTreeFolderName: string | null;
    recipeFileName: string;
}

export interface IKnownRecipeRun {
    runFolderName: string;
    treeFolderNames: string[];
}

/*
    "recorded" is a datasetSource.json the reader type-checked; "inferred" is a data set written
    before that file existed, linked from the names of the copies in its BaseArtifactFiles.
*/
export interface IDatasetSourceReadResult {
    status: DatasetSourceStatus;
    basis: 'recorded' | 'inferred' | 'none';
    recipeRunFolderName: string | null;
    recipeTreeFolderName: string | null;
    datasetSource?: IDatasetSource;
    reason: string;
    /*
        Set only on an "unknown" result whose source still names a tree folder -- a run folder that
        is gone, or legacy copies that disagree on the run. The tree is a plain name either way, so
        a reader can still place the data set under that tree with its version unknown.
    */
    treeFolderNameHint?: string;
}

export interface ILegacyRecordCountResult {
    recordCountsByObject: Record<string, number>;
    unreadableFileNames: string[];
}

/*
    An adapted data set's name says nothing of its backend, so its fakerService is null and is read
    from its datasetSource.json instead.
*/
export interface IDatasetFolderNameDetail {
    fakerService: DatasetSourceFakerService | null;
    timestamp: string;
    collisionSuffix: number | null;
    // THE "<source name>-adapted-<ts>" FORM (#448), WITH THE NAME IT WAS ADAPTED FROM
    adaptedFromName?: string;
}

export interface IDatasetListing {
    datasetFolderName: string;
    datasetFolderPath: string;
    folderNameDetail: IDatasetFolderNameDetail;
    source: IDatasetSourceReadResult;
}

export class DatasetSourceService {

    /*
        A name with no separator can only act as a path when it IS "." or "..", so only those
        segments are refused: "my..recipe.yml" or "team..v2" is a name a hand-placed recipe can have.
    */
    static isSafeFolderOrFileName(candidateName: string): boolean {

        return candidateName.length > 0
                && candidateName !== '.'
                && candidateName !== '..'
                && !candidateName.includes('/')
                && !candidateName.includes('\\');

    }

    /*
        Where a recipe sits under GeneratedRecipes, as names. Generate Treecipe writes
        <run>/<tree>/<file>; a recipe placed directly under GeneratedRecipes belongs to no run.
        Throws rather than recording a name that is not one, because the file is read back as names
        and a separator in one, or a name that is "." or "..", would make it a path. The message
        names NO part of the path: it reaches a VS Code notification, which renders
        "[label](command:...)" in a file name as a link that runs the command.
    */
    static resolveRecipeSourceNames(generatedRecipesFolderPath: string, recipeFilePath: string): IRecipeSourceNames {

        const relativeRecipePath = path.relative(path.resolve(generatedRecipesFolderPath), path.resolve(recipeFilePath));
        const pathSegments = relativeRecipePath.split(/[\\/]/).filter(pathSegment => pathSegment.length > 0);

        const recipeFileName = pathSegments.at(-1) ?? '';
        const recipeRunFolderName = pathSegments.length >= 2 ? pathSegments[0] : null;
        const recipeTreeFolderName = pathSegments.length >= 3 ? pathSegments.at(-2) : null;

        const recordedNames = [recipeFileName, recipeRunFolderName, recipeTreeFolderName].filter(recordedName => recordedName !== null);
        if ( path.isAbsolute(relativeRecipePath) || !recordedNames.every(recordedName => this.isSafeFolderOrFileName(recordedName)) ) {
            throw new Error('The selected recipe is not inside the GeneratedRecipes folder, or a folder or file name on its path is not a plain name, so its data set source cannot be recorded.');
        }

        return { recipeRunFolderName, recipeTreeFolderName, recipeFileName };

    }

    static countRecordsByObject(collectionsApiContentBySObject: Map<string, { records?: unknown }>): Record<string, number> {

        const recordCountsByObject: Record<string, number> = Object.create(null);

        collectionsApiContentBySObject.forEach((collectionsApiContent, sobjectApiName) => {
            const records = collectionsApiContent?.records;
            recordCountsByObject[sobjectApiName] = Array.isArray(records) ? records.length : 0;
        });

        return recordCountsByObject;

    }

    static buildDatasetSource(recipeSourceNames: IRecipeSourceNames,
                                fakerService: DatasetSourceFakerService,
                                generatedAt: string,
                                recordCountsByObject: Record<string, number>,
                                excludedObjectApiNames: string[] = [],
                                excludedFieldApiNamesByObject: Record<string, string[]> = {},
                                objectCountsByObject: Record<string, number> = {},
                                fixedValuesByObject: Record<string, Record<string, string>> = {},
                                constraintsByObject: Record<string, Record<string, IDatasetSourceFieldConstraint>> = {},
                                validationRulesOffByObject: Record<string, string[]> = {},
                                recordTypesByObject: Record<string, string[]> = {}): IDatasetSource {

        // fromEntries DEFINES EACH KEY, SO AN OBJECT NAMED __proto__ IS RECORDED RATHER THAN SET AS A PROTOTYPE
        const recordedFieldExclusions = Object.entries(excludedFieldApiNamesByObject).filter(([, fieldApiNames]) => fieldApiNames.length > 0);
        const recordedObjectCounts = Object.entries(objectCountsByObject);
        const recordedFixedValues = Object.entries(fixedValuesByObject).filter(([, fixedValuesByField]) => Object.keys(fixedValuesByField).length > 0);
        const recordedConstraints = Object.entries(constraintsByObject).filter(([, constraintsByField]) => Object.keys(constraintsByField).length > 0);
        const recordedValidationRulesOff = Object.entries(validationRulesOffByObject).filter(([, fieldApiNames]) => fieldApiNames.length > 0);
        const recordedRecordTypes = Object.entries(recordTypesByObject).filter(([, developerNames]) => developerNames.length > 0);

        return {
            schemaVersion: DATASET_SOURCE_SCHEMA_VERSION,
            origin: 'runFaker',
            recipeRunFolderName: recipeSourceNames.recipeRunFolderName,
            recipeTreeFolderName: recipeSourceNames.recipeTreeFolderName,
            recipeFileName: recipeSourceNames.recipeFileName,
            fakerService: fakerService,
            generatedAt: generatedAt,
            recordCountsByObject: recordCountsByObject,
            ...( excludedObjectApiNames.length > 0 ? { excludedObjectApiNames: [...excludedObjectApiNames] } : {} ),
            ...( recordedFieldExclusions.length > 0
                ? { excludedFieldApiNamesByObject: Object.fromEntries(recordedFieldExclusions.map(([objectApiName, fieldApiNames]) => [objectApiName, [...fieldApiNames]])) }
                : {} ),
            ...( recordedObjectCounts.length > 0 ? { objectCountsByObject: Object.fromEntries(recordedObjectCounts) } : {} ),
            ...( recordedFixedValues.length > 0
                ? { fixedValuesByObject: Object.fromEntries(recordedFixedValues.map(([objectApiName, fixedValuesByField]) => [objectApiName, Object.fromEntries(Object.entries(fixedValuesByField))])) }
                : {} ),
            ...( recordedConstraints.length > 0
                ? { constraintsByObject: Object.fromEntries(recordedConstraints.map(([objectApiName, constraintsByField]) => [objectApiName, Object.fromEntries(Object.entries(constraintsByField).map(([fieldApiName, constraint]) => [fieldApiName, DatasetSourceService.copyFieldConstraint(constraint)]))])) }
                : {} ),
            ...( recordedValidationRulesOff.length > 0
                ? { validationRulesOffByObject: Object.fromEntries(recordedValidationRulesOff.map(([objectApiName, fieldApiNames]) => [objectApiName, [...fieldApiNames]])) }
                : {} ),
            ...( recordedRecordTypes.length > 0
                ? { recordTypesByObject: Object.fromEntries(recordedRecordTypes.map(([objectApiName, developerNames]) => [objectApiName, [...developerNames]])) }
                : {} )
        };

    }

    static buildCreateInOrgDatasetSource(recipeSourceNames: IRecipeSourceNames,
                                            fakerService: DatasetSourceFakerService,
                                            generatedAt: string,
                                            recordCountsByObject: Record<string, number>,
                                            orgUsername: string,
                                            createdObjectApiName: string,
                                            createdRecordIds: string[],
                                            lookupParentsByField: Record<string, LookupParentRecord> = {}): IDatasetSource {

        const recordedLookupParents = Object.entries(lookupParentsByField);


        return {
            ...this.buildDatasetSource(recipeSourceNames, fakerService, generatedAt, recordCountsByObject),
            origin: 'createInOrg',
            orgUsername: orgUsername,
            createdObjectApiName: createdObjectApiName,
            createdRecordIds: [...createdRecordIds],
            ...( recordedLookupParents.length > 0
                ? { lookupParentsByField: Object.fromEntries(recordedLookupParents.map(([fieldApiName, lookupParent]) => [fieldApiName, Array.isArray(lookupParent) ? [...lookupParent] : lookupParent])) }
                : {} )
        };

    }

    static buildAdaptDatasetSource(recipeSourceNames: IRecipeSourceNames,
                                    fakerService: DatasetSourceFakerService,
                                    generatedAt: string,
                                    recordCountsByObject: Record<string, number>,
                                    adaptation: IDatasetSourceAdaptation): IDatasetSource {

        return {
            ...this.buildDatasetSource(recipeSourceNames, fakerService, generatedAt, recordCountsByObject),
            origin: 'adapt',
            adaptation: this.copyAdaptation(adaptation)
        };

    }

    // fromEntries DEFINES EACH KEY, SO AN OBJECT NAMED __proto__ IS RECORDED RATHER THAN SET AS A PROTOTYPE; ONLY THE SHAPE'S FIELDS ARE CARRIED
    static copyAdaptation(adaptation: IDatasetSourceAdaptation): IDatasetSourceAdaptation {

        return {
            parentObjectApiName: adaptation.parentObjectApiName,
            whereText: adaptation.whereText,
            orgUsername: adaptation.orgUsername,
            updatedFieldsByObject: Object.fromEntries(Object.entries(adaptation.updatedFieldsByObject).map(([objectApiName, adaptedFields]) => [
                objectApiName,
                adaptedFields.map(adaptedField => ({ fieldApiName: adaptedField.fieldApiName, ...( adaptedField.isOrgOnly === true ? { isOrgOnly: true as const } : {} ) }))
            ])),
            addedObjectApiNames: [...adaptation.addedObjectApiNames],
            insertedRecordIdsByObject: Object.fromEntries(Object.entries(adaptation.insertedRecordIdsByObject).map(([objectApiName, recordIds]) => [objectApiName, [...recordIds]])),
            adaptedRecipeFileName: adaptation.adaptedRecipeFileName,
            ...this.copyOptionalAdaptationFields(adaptation)
        };

    }

    /*
        The two fields #810 added, each carried only when it is what the Adapter writes: a branch
        root that is an api name, run files of a known kind with a plain file name. Anything else is
        left out, on a write and on a read, so a file with a malformed one still reads as adapted.
    */
    static copyOptionalAdaptationFields(adaptation: { branchRootObjectApiName?: unknown; runFiles?: unknown }): Pick<IDatasetSourceAdaptation, 'branchRootObjectApiName' | 'runFiles'> {

        const { branchRootObjectApiName, runFiles } = adaptation;
        const isRunFile = (candidate: unknown): candidate is IDatasetSourceAdapterRunFile => typeof candidate === 'object' && candidate !== null
            && ADAPTER_RUN_FILE_KINDS.includes(( candidate as IDatasetSourceAdapterRunFile ).kind)
            && typeof ( candidate as IDatasetSourceAdapterRunFile ).fileName === 'string'
            && ADAPTER_RUN_FILE_NAME_PATTERN.test(( candidate as IDatasetSourceAdapterRunFile ).fileName)
            && !( candidate as IDatasetSourceAdapterRunFile ).fileName.includes('..');
        const copiedRunFiles = Array.isArray(runFiles) && runFiles.length <= DATASET_SOURCE_MAX_ADAPTER_RUN_FILES
            ? runFiles.filter(isRunFile).map(runFile => ({ kind: runFile.kind, fileName: runFile.fileName }))
            : [];

        return {
            ...( typeof branchRootObjectApiName === 'string' && DATASET_SOURCE_API_NAME_PATTERN.test(branchRootObjectApiName) ? { branchRootObjectApiName: branchRootObjectApiName } : {} ),
            ...( copiedRunFiles.length > 0 ? { runFiles: copiedRunFiles } : {} )
        };

    }

    // "20261025-143005" IN UTC, AS THE OTHER DATA SET NAMES AND THEIR "... UTC" LABEL ARE
    static buildAdaptedTimestamp(date: Date): string {

        const twoDigits = (value: number) => String(value).padStart(2, '0');
        return `${date.getUTCFullYear()}${twoDigits(date.getUTCMonth() + 1)}${twoDigits(date.getUTCDate())}-${twoDigits(date.getUTCHours())}${twoDigits(date.getUTCMinutes())}${twoDigits(date.getUTCSeconds())}`;

    }

    // UNDEFINED FOR A SOURCE NAME THAT IS NOT A PLAIN NAME, WHICH WOULD MAKE THE FOLDER NAME A PATH
    static buildAdaptedDatasetFolderName(sourceName: string, date: Date): string | undefined {

        const adaptedFolderName = `${sourceName}${DATASET_ADAPTED_NAME_MARKER}${this.buildAdaptedTimestamp(date)}`;
        return this.isSafeFolderOrFileName(sourceName) && this.parseDatasetFolderName(adaptedFolderName) ? adaptedFolderName : undefined;

    }

    static writeDatasetSourceFile(baseArtifactsFolderPath: string, datasetSource: IDatasetSource): string {

        const datasetSourceFilePath = path.join(baseArtifactsFolderPath, DATASET_SOURCE_FILE_NAME);
        fs.writeFileSync(datasetSourceFilePath, `${JSON.stringify(datasetSource, null, 2)}\n`);
        return datasetSourceFilePath;

    }

    static parseDatasetFolderName(datasetFolderName: string): IDatasetFolderNameDetail | undefined {

        const folderNameMatch = DATASET_FOLDER_NAME_PATTERN.exec(datasetFolderName);
        if ( !folderNameMatch ) {
            return this.parseAdaptedDatasetFolderName(datasetFolderName);
        }

        const [, fakerJsIndicator, timestamp, collisionSuffix] = folderNameMatch;

        return {
            fakerService: fakerJsIndicator ? 'faker-js' : 'snowfakery',
            timestamp: timestamp,
            collisionSuffix: collisionSuffix ? Number(collisionSuffix) : null
        };

    }

    private static parseAdaptedDatasetFolderName(datasetFolderName: string): IDatasetFolderNameDetail | undefined {

        const adaptedMatch = ADAPTED_DATASET_FOLDER_NAME_PATTERN.exec(datasetFolderName);
        if ( !adaptedMatch || !this.isSafeFolderOrFileName(adaptedMatch[1]) ) {
            return undefined;
        }

        const [, adaptedFromName, year, month, day, hours, minutes, seconds, collisionSuffix] = adaptedMatch;
        const parsedDate = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hours), Number(minutes), Number(seconds)));

        // "20261399-250000" HAS THE SHAPE OF A TIMESTAMP AND IS NOT ONE
        if ( this.buildAdaptedTimestamp(parsedDate) !== `${year}${month}${day}-${hours}${minutes}${seconds}` ) {
            return undefined;
        }

        return {
            fakerService: null,
            timestamp: `${year}-${month}-${day}T${hours}-${minutes}-${seconds}`,
            collisionSuffix: collisionSuffix ? Number(collisionSuffix) : null,
            adaptedFromName: adaptedFromName
        };

    }

    // EVERY RUN FOLDER UNDER GeneratedRecipes WITH THE TREE FOLDERS DIRECTLY INSIDE IT -- WHAT A RECORDED NAME IS MATCHED AGAINST
    static findKnownRecipeRuns(generatedRecipesFolderPath: string): IKnownRecipeRun[] {

        const runFolderEntries = this.readDirectoryEntries(generatedRecipesFolderPath);

        return runFolderEntries
            .filter(runFolderEntry => runFolderEntry.isDirectory() && RECIPE_RUN_FOLDER_NAME_PATTERN.test(runFolderEntry.name))
            .map(runFolderEntry => ({
                runFolderName: runFolderEntry.name,
                treeFolderNames: this.readDirectoryEntries(path.join(generatedRecipesFolderPath, runFolderEntry.name))
                    .filter(treeFolderEntry => treeFolderEntry.isDirectory())
                    .map(treeFolderEntry => treeFolderEntry.name)
                    .sort()
            }))
            .sort((firstRun, secondRun) => (firstRun.runFolderName < secondRun.runFolderName ? -1 : firstRun.runFolderName > secondRun.runFolderName ? 1 : 0));

    }

    static findDatasets(fakeDataSetsFolderPath: string, knownRecipeRuns: IKnownRecipeRun[]): IDatasetListing[] {

        const datasetListings: IDatasetListing[] = [];

        this.readDirectoryEntries(fakeDataSetsFolderPath).forEach(datasetFolderEntry => {

            const folderNameDetail = datasetFolderEntry.isDirectory() ? this.parseDatasetFolderName(datasetFolderEntry.name) : undefined;
            if ( !folderNameDetail ) {
                return;
            }

            const datasetFolderPath = path.join(fakeDataSetsFolderPath, datasetFolderEntry.name);

            datasetListings.push({
                datasetFolderName: datasetFolderEntry.name,
                datasetFolderPath: datasetFolderPath,
                folderNameDetail: folderNameDetail,
                source: this.readDatasetSource(datasetFolderPath, knownRecipeRuns)
            });

        });

        return datasetListings.sort((firstListing, secondListing) => (
            (firstListing.datasetFolderName < secondListing.datasetFolderName ? -1 : firstListing.datasetFolderName > secondListing.datasetFolderName ? 1 : 0)
        ));

    }

    // NEVER THROWS: A DATA SET THE READER CANNOT PLACE IS A STATUS, NOT A FAILURE OF WHATEVER IS LISTING IT
    static readDatasetSource(datasetFolderPath: string, knownRecipeRuns: IKnownRecipeRun[]): IDatasetSourceReadResult {

        const baseArtifactsFolderPath = path.join(datasetFolderPath, BASE_ARTIFACT_FILES_FOLDER_NAME);
        const datasetSourceFilePath = path.join(baseArtifactsFolderPath, DATASET_SOURCE_FILE_NAME);

        let datasetSourceContent: string;
        try {
            datasetSourceContent = fs.readFileSync(datasetSourceFilePath, 'utf8');
        } catch (readError) {
            if ( (readError as NodeJS.ErrnoException)?.code === 'ENOENT' ) {
                return this.inferLegacyDatasetSource(datasetFolderPath, baseArtifactsFolderPath, knownRecipeRuns);
            }
            return this.buildReadResult('unreadable', 'recorded', `${DATASET_SOURCE_FILE_NAME} could not be read.`);
        }

        let parsedDatasetSource: unknown;
        try {
            parsedDatasetSource = JSON.parse(datasetSourceContent);
        } catch {
            return this.buildReadResult('unreadable', 'recorded', `${DATASET_SOURCE_FILE_NAME} is not valid JSON.`);
        }

        const datasetSource = this.typeCheckDatasetSource(parsedDatasetSource);
        if ( !datasetSource ) {
            return this.buildReadResult('unreadable', 'recorded', `${DATASET_SOURCE_FILE_NAME} does not have the expected fields.`);
        }

        return this.matchRecordedNames(datasetSource, knownRecipeRuns);

    }

    static typeCheckDatasetSource(parsedDatasetSource: unknown): IDatasetSource | undefined {

        if ( typeof parsedDatasetSource !== 'object' || parsedDatasetSource === null || Array.isArray(parsedDatasetSource) ) {
            return undefined;
        }

        const candidate = parsedDatasetSource as Record<string, unknown>;
        const isStringOrNull = (candidateValue: unknown) => candidateValue === null || typeof candidateValue === 'string';

        const recordCounts = candidate.recordCountsByObject;
        const isRecordCountMap = typeof recordCounts === 'object'
                                    && recordCounts !== null
                                    && !Array.isArray(recordCounts)
                                    && Object.values(recordCounts).every(recordCount => (
                                        typeof recordCount === 'number' && Number.isInteger(recordCount) && recordCount >= 0
                                    ));

        const isCreateInOrg = candidate.origin === 'createInOrg';
        const isCreateInOrgDetailValid = !isCreateInOrg || (
            typeof candidate.orgUsername === 'string'
            && typeof candidate.createdObjectApiName === 'string'
            && Array.isArray(candidate.createdRecordIds)
            && candidate.createdRecordIds.every(createdRecordId => typeof createdRecordId === 'string')
        );

        // PRESENT EXACTLY ON AN adapt FILE (#448), AND THEN WHOLE
        const isAdapt = candidate.origin === 'adapt';
        const adaptation = candidate.adaptation;
        const isAdaptationValid = isAdapt ? this.isAdaptation(adaptation) : adaptation === undefined;

        // OPTIONAL, SO A FILE WRITTEN BEFORE #219 READS AS IT ALWAYS DID; PRESENT, IT MUST BE A LIST OF NAMES
        const excludedObjectApiNames = candidate.excludedObjectApiNames;
        const isExcludedObjectListValid = excludedObjectApiNames === undefined || (
            Array.isArray(excludedObjectApiNames)
            && excludedObjectApiNames.every(excludedObjectApiName => typeof excludedObjectApiName === 'string')
        );

        // OPTIONAL TOO (#220); PRESENT, IT MUST MAP EACH NAME TO A LIST OF NAMES
        const excludedFieldApiNamesByObject = candidate.excludedFieldApiNamesByObject;
        const isExcludedFieldMapValid = excludedFieldApiNamesByObject === undefined || (
            typeof excludedFieldApiNamesByObject === 'object'
            && excludedFieldApiNamesByObject !== null
            && !Array.isArray(excludedFieldApiNamesByObject)
            && Object.values(excludedFieldApiNamesByObject).every(fieldApiNames => (
                Array.isArray(fieldApiNames) && fieldApiNames.every(fieldApiName => typeof fieldApiName === 'string')
            ))
        );

        // OPTIONAL TOO (#255); PRESENT, IT MUST MAP EACH NAME TO A WHOLE NUMBER OF ONE OR MORE
        const objectCountsByObject = candidate.objectCountsByObject;
        const isObjectCountMapValid = objectCountsByObject === undefined || (
            typeof objectCountsByObject === 'object'
            && objectCountsByObject !== null
            && !Array.isArray(objectCountsByObject)
            && Object.values(objectCountsByObject).every(objectCount => typeof objectCount === 'number' && Number.isSafeInteger(objectCount) && objectCount >= 1)
        );

        // OPTIONAL TOO (#325); THE SAME SHAPE AS THE UNTICKED FIELDS
        const validationRulesOffByObject = candidate.validationRulesOffByObject;
        const isValidationRulesOffMapValid = validationRulesOffByObject === undefined || (
            typeof validationRulesOffByObject === 'object'
            && validationRulesOffByObject !== null
            && !Array.isArray(validationRulesOffByObject)
            && Object.values(validationRulesOffByObject).every(fieldApiNames => (
                Array.isArray(fieldApiNames) && fieldApiNames.every(fieldApiName => typeof fieldApiName === 'string')
            ))
        );

        // OPTIONAL TOO (#262); PRESENT, IT MUST MAP EACH NAME TO A MAP OF NAMES TO STRINGS
        const fixedValuesByObject = candidate.fixedValuesByObject;
        const isFixedValueMapValid = fixedValuesByObject === undefined || (
            typeof fixedValuesByObject === 'object'
            && fixedValuesByObject !== null
            && !Array.isArray(fixedValuesByObject)
            && Object.values(fixedValuesByObject).every(fixedValuesByField => (
                typeof fixedValuesByField === 'object'
                && fixedValuesByField !== null
                && !Array.isArray(fixedValuesByField)
                && Object.values(fixedValuesByField).every(fixedValue => typeof fixedValue === 'string')
            ))
        );

        // OPTIONAL TOO (#323); PRESENT, IT MUST MAP EACH NAME TO A MAP OF NAMES TO { min?, max? } STRINGS, AT LEAST ONE SET
        const constraintsByObject = candidate.constraintsByObject;
        const isConstraintMapValid = constraintsByObject === undefined || (
            typeof constraintsByObject === 'object'
            && constraintsByObject !== null
            && !Array.isArray(constraintsByObject)
            && Object.values(constraintsByObject).every(constraintsByField => (
                typeof constraintsByField === 'object'
                && constraintsByField !== null
                && !Array.isArray(constraintsByField)
                && Object.values(constraintsByField).every(constraint => this.isFieldConstraint(constraint))
            ))
        );

        // OPTIONAL, AND ONLY ON A createInOrg FILE (#254); PRESENT, EACH VALUE IS "random", "blank" OR A LIST OF Ids
        const lookupParentsByField = candidate.lookupParentsByField;
        const isLookupParentMapValid = lookupParentsByField === undefined || (
            isCreateInOrg
            && typeof lookupParentsByField === 'object'
            && lookupParentsByField !== null
            && !Array.isArray(lookupParentsByField)
            && Object.values(lookupParentsByField).every(lookupParent => (
                lookupParent === 'random'
                || lookupParent === 'blank'
                || ( Array.isArray(lookupParent) && lookupParent.every(parentRecordId => typeof parentRecordId === 'string') )
            ))
        );

        const isValid = candidate.schemaVersion === DATASET_SOURCE_SCHEMA_VERSION
                        && (candidate.origin === 'runFaker' || isCreateInOrg || isAdapt)
                        && isCreateInOrgDetailValid
                        && isAdaptationValid
                        && isExcludedObjectListValid
                        && isExcludedFieldMapValid
                        && isObjectCountMapValid
                        && isFixedValueMapValid
                        && isConstraintMapValid
                        && isValidationRulesOffMapValid
                        && isLookupParentMapValid
                        && isStringOrNull(candidate.recipeRunFolderName)
                        && isStringOrNull(candidate.recipeTreeFolderName)
                        && typeof candidate.recipeFileName === 'string'
                        && (candidate.fakerService === 'faker-js' || candidate.fakerService === 'snowfakery')
                        && typeof candidate.generatedAt === 'string'
                        && isRecordCountMap;

        if ( !isValid ) {
            return undefined;
        }

        const recordCountsByObject: Record<string, number> = Object.create(null);
        Object.entries(recordCounts as Record<string, number>).forEach(([sobjectApiName, recordCount]) => {
            recordCountsByObject[sobjectApiName] = recordCount;
        });

        let readFieldExclusions: Record<string, string[]> | undefined;
        if ( excludedFieldApiNamesByObject !== undefined ) {
            readFieldExclusions = Object.create(null) as Record<string, string[]>;
            Object.entries(excludedFieldApiNamesByObject as Record<string, string[]>).forEach(([objectApiName, fieldApiNames]) => {
                ( readFieldExclusions as Record<string, string[]> )[objectApiName] = [...fieldApiNames];
            });
        }

        let readValidationRulesOff: Record<string, string[]> | undefined;
        if ( validationRulesOffByObject !== undefined ) {
            readValidationRulesOff = Object.create(null) as Record<string, string[]>;
            Object.entries(validationRulesOffByObject as Record<string, string[]>).forEach(([objectApiName, fieldApiNames]) => {
                ( readValidationRulesOff as Record<string, string[]> )[objectApiName] = [...fieldApiNames];
            });
        }

        let readObjectCounts: Record<string, number> | undefined;
        if ( objectCountsByObject !== undefined ) {
            readObjectCounts = Object.create(null) as Record<string, number>;
            Object.entries(objectCountsByObject as Record<string, number>).forEach(([objectApiName, objectCount]) => {
                ( readObjectCounts as Record<string, number> )[objectApiName] = objectCount;
            });
        }

        let readFixedValues: Record<string, Record<string, string>> | undefined;
        if ( fixedValuesByObject !== undefined ) {
            readFixedValues = Object.create(null) as Record<string, Record<string, string>>;
            Object.entries(fixedValuesByObject as Record<string, Record<string, string>>).forEach(([objectApiName, fixedValuesByField]) => {
                const readByField = Object.create(null) as Record<string, string>;
                Object.entries(fixedValuesByField).forEach(([fieldApiName, fixedValue]) => {
                    readByField[fieldApiName] = fixedValue;
                });
                ( readFixedValues as Record<string, Record<string, string>> )[objectApiName] = readByField;
            });
        }

        let readConstraints: Record<string, Record<string, IDatasetSourceFieldConstraint>> | undefined;
        if ( constraintsByObject !== undefined ) {
            readConstraints = Object.create(null) as Record<string, Record<string, IDatasetSourceFieldConstraint>>;
            Object.entries(constraintsByObject as Record<string, Record<string, IDatasetSourceFieldConstraint>>).forEach(([objectApiName, constraintsByField]) => {
                const readByField = Object.create(null) as Record<string, IDatasetSourceFieldConstraint>;
                Object.entries(constraintsByField).forEach(([fieldApiName, constraint]) => {
                    readByField[fieldApiName] = this.copyFieldConstraint(constraint);
                });
                ( readConstraints as Record<string, Record<string, IDatasetSourceFieldConstraint>> )[objectApiName] = readByField;
            });
        }

        const readRecordTypes = this.readRecordTypesByObject(candidate.recordTypesByObject);

        let readLookupParents: Record<string, LookupParentRecord> | undefined;
        if ( lookupParentsByField !== undefined ) {
            readLookupParents = Object.create(null) as Record<string, LookupParentRecord>;
            Object.entries(lookupParentsByField as Record<string, LookupParentRecord>).forEach(([fieldApiName, lookupParent]) => {
                ( readLookupParents as Record<string, LookupParentRecord> )[fieldApiName] = Array.isArray(lookupParent) ? [...lookupParent] : lookupParent;
            });
        }

        return {
            schemaVersion: DATASET_SOURCE_SCHEMA_VERSION,
            origin: isCreateInOrg ? 'createInOrg' : isAdapt ? 'adapt' : 'runFaker',
            recipeRunFolderName: candidate.recipeRunFolderName as string | null,
            recipeTreeFolderName: candidate.recipeTreeFolderName as string | null,
            recipeFileName: candidate.recipeFileName as string,
            fakerService: candidate.fakerService as DatasetSourceFakerService,
            generatedAt: candidate.generatedAt as string,
            recordCountsByObject: recordCountsByObject,
            ...( isCreateInOrg ? {
                orgUsername: candidate.orgUsername as string,
                createdObjectApiName: candidate.createdObjectApiName as string,
                createdRecordIds: [...(candidate.createdRecordIds as string[])],
                ...( readLookupParents ? { lookupParentsByField: readLookupParents } : {} )
            } : {} ),
            ...( Array.isArray(excludedObjectApiNames) ? { excludedObjectApiNames: [...(excludedObjectApiNames as string[])] } : {} ),
            ...( readFieldExclusions ? { excludedFieldApiNamesByObject: readFieldExclusions } : {} ),
            ...( readObjectCounts ? { objectCountsByObject: readObjectCounts } : {} ),
            ...( readFixedValues ? { fixedValuesByObject: readFixedValues } : {} ),
            ...( readConstraints ? { constraintsByObject: readConstraints } : {} ),
            ...( readValidationRulesOff ? { validationRulesOffByObject: readValidationRulesOff } : {} ),
            ...( readRecordTypes ? { recordTypesByObject: readRecordTypes } : {} ),
            ...( isAdapt ? { adaptation: this.readAdaptation(adaptation as IDatasetSourceAdaptation) } : {} )
        };

    }

    /*
        The record types a data set carries (#621), as untrusted JSON. Unlike the fields above, a tag
        only labels a row, so one out of shape is dropped and the rest of the file still reads: every
        object and developer name must be an api name, each list non-empty, and the map has no prototype.
        The file arrives with a cloned repository, and the panel draws the tag as one chip, so a tag
        naming more than an org could hold is dropped too.
    */
    static readRecordTypesByObject(candidate: unknown): Record<string, string[]> | undefined {

        if ( typeof candidate !== 'object' || candidate === null || Array.isArray(candidate) ) {
            return undefined;
        }

        const entries = Object.entries(candidate as Record<string, unknown>);
        const isEveryEntryValid = entries.length > 0 && entries.length <= DATASET_SOURCE_MAX_RECORD_TYPE_OBJECTS && entries.every(([objectApiName, developerNames]) => (
            DATASET_SOURCE_API_NAME_PATTERN.test(objectApiName)
            && Array.isArray(developerNames)
            && developerNames.length > 0
            && developerNames.length <= DATASET_SOURCE_MAX_RECORD_TYPES_PER_OBJECT
            && developerNames.every(developerName => typeof developerName === 'string' && DATASET_SOURCE_API_NAME_PATTERN.test(developerName))
        ));

        if ( !isEveryEntryValid ) {
            return undefined;
        }

        const readRecordTypes = Object.create(null) as Record<string, string[]>;
        entries.forEach(([objectApiName, developerNames]) => {
            readRecordTypes[objectApiName] = [...( developerNames as string[] )];
        });
        return readRecordTypes;

    }

    /*
        An adapt file's "adaptation" as untrusted JSON (#448): every field of the shape, each the type
        it is written as, the object and field names and the Ids strings, the record Ids lists of
        strings. Anything out of shape makes the whole file unreadable.
    */
    static isAdaptation(candidate: unknown): candidate is IDatasetSourceAdaptation {

        const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
        const isStringList = (value: unknown) => Array.isArray(value) && value.every(listItem => typeof listItem === 'string');

        if ( !isPlainObject(candidate) ) {
            return false;
        }

        const { parentObjectApiName, whereText, orgUsername, updatedFieldsByObject, addedObjectApiNames, insertedRecordIdsByObject, adaptedRecipeFileName } = candidate;

        const isAdaptedField = (value: unknown) => isPlainObject(value)
                                                    && typeof value.fieldApiName === 'string'
                                                    && ( value.isOrgOnly === undefined || value.isOrgOnly === true );

        return typeof parentObjectApiName === 'string'
            && typeof whereText === 'string'
            && typeof orgUsername === 'string'
            && isPlainObject(updatedFieldsByObject)
            && Object.values(updatedFieldsByObject).every(adaptedFields => Array.isArray(adaptedFields) && adaptedFields.every(isAdaptedField))
            && isStringList(addedObjectApiNames)
            && isPlainObject(insertedRecordIdsByObject)
            && Object.values(insertedRecordIdsByObject).every(isStringList)
            && ( adaptedRecipeFileName === null || typeof adaptedRecipeFileName === 'string' );

    }

    // READ BACK WITH NO PROTOTYPE ON ITS NAME-KEYED MAPS
    private static readAdaptation(adaptation: IDatasetSourceAdaptation): IDatasetSourceAdaptation {

        const copiedAdaptation = this.copyAdaptation(adaptation);
        const toPrototypeless = <T>(record: Record<string, T>): Record<string, T> => {
            const prototypeless = Object.create(null) as Record<string, T>;
            Object.entries(record).forEach(([key, value]) => { prototypeless[key] = value; });
            return prototypeless;
        };

        return {
            ...copiedAdaptation,
            updatedFieldsByObject: toPrototypeless(copiedAdaptation.updatedFieldsByObject),
            insertedRecordIdsByObject: toPrototypeless(copiedAdaptation.insertedRecordIdsByObject)
        };

    }

    static isFieldConstraint(candidate: unknown): candidate is IDatasetSourceFieldConstraint {

        if ( typeof candidate !== 'object' || candidate === null || Array.isArray(candidate) ) {
            return false;
        }
        const { min, max } = candidate as Record<string, unknown>;
        return ( min !== undefined || max !== undefined )
            && ( min === undefined || typeof min === 'string' )
            && ( max === undefined || typeof max === 'string' );

    }

    // ONLY THE TWO BOUNDS, SO NOTHING ELSE A HAND-EDITED FILE CARRIES IS PASSED ON
    static copyFieldConstraint(constraint: IDatasetSourceFieldConstraint): IDatasetSourceFieldConstraint {
        return {
            ...( constraint.min !== undefined ? { min: constraint.min } : {} ),
            ...( constraint.max !== undefined ? { max: constraint.max } : {} )
        };
    }

    private static matchRecordedNames(datasetSource: IDatasetSource, knownRecipeRuns: IKnownRecipeRun[]): IDatasetSourceReadResult {

        const { recipeRunFolderName, recipeTreeFolderName, recipeFileName } = datasetSource;

        const recordedNames = [recipeFileName, recipeRunFolderName, recipeTreeFolderName].filter(recordedName => recordedName !== null);
        if ( !recordedNames.every(recordedName => this.isSafeFolderOrFileName(recordedName)) ) {
            return { ...this.buildReadResult('unknown', 'recorded', 'A recorded name is not a plain folder or file name.'), datasetSource };
        }

        const unknownResult = (reason: string) => ({
            ...this.buildReadResult('unknown', 'recorded', reason),
            datasetSource,
            ...( recipeTreeFolderName !== null ? { treeFolderNameHint: recipeTreeFolderName } : {} )
        });

        if ( recipeRunFolderName === null ) {
            return recipeTreeFolderName === null
                ? { ...this.buildReadResult('linked', 'recorded', 'The recipe was not in a Generate Treecipe run folder.'), datasetSource }
                : unknownResult('A tree folder is recorded without a run folder.');
        }

        const matchingRun = knownRecipeRuns.find(knownRun => knownRun.runFolderName === recipeRunFolderName);
        if ( !matchingRun ) {
            return unknownResult(`No recipe run folder named "${recipeRunFolderName}" was found.`);
        }

        if ( recipeTreeFolderName !== null && !matchingRun.treeFolderNames.includes(recipeTreeFolderName) ) {
            return unknownResult(`The recipe run "${recipeRunFolderName}" has no tree folder named "${recipeTreeFolderName}".`);
        }

        return {
            status: 'linked',
            basis: 'recorded',
            recipeRunFolderName: recipeRunFolderName,
            recipeTreeFolderName: recipeTreeFolderName,
            datasetSource: datasetSource,
            reason: 'Linked from datasetSource.json.'
        };

    }

    /*
        A data set from before datasetSource.json. Its BaseArtifactFiles holds a copy of the recipe
        and of the run's wrapper, each prefixed and otherwise keeping the name Generate Treecipe gave
        it: the wrapper's name carries the run timestamp and the recipe's carries the tree folder.
        Exactly one of each, agreeing on the timestamp and naming a run and tree that are still on
        disk, links it; anything less is "unknown" rather than a guess.
    */
    private static inferLegacyDatasetSource(datasetFolderPath: string,
                                            baseArtifactsFolderPath: string,
                                            knownRecipeRuns: IKnownRecipeRun[]): IDatasetSourceReadResult {

        const baseArtifactFileNames = this.readDirectoryEntries(baseArtifactsFolderPath)
            .filter(baseArtifactEntry => baseArtifactEntry.isFile())
            .map(baseArtifactEntry => baseArtifactEntry.name);

        const recipeCopyFileNames = baseArtifactFileNames.filter(fileName => fileName.startsWith(ORIGINAL_RECIPE_FILE_PREFIX));
        const wrapperCopyFileNames = baseArtifactFileNames.filter(fileName => fileName.startsWith(ORIGINAL_WRAPPER_FILE_PREFIX));

        if ( recipeCopyFileNames.length === 0 && wrapperCopyFileNames.length === 0 ) {
            return this.buildReadResult('absent', 'none', `The data set at "${path.basename(datasetFolderPath)}" records no source.`);
        }

        const unknownResult = (reason: string) => this.buildReadResult('unknown', 'inferred', reason);

        if ( wrapperCopyFileNames.length !== 1 ) {
            return unknownResult(`Expected one treecipe wrapper copy, found ${wrapperCopyFileNames.length}.`);
        }

        if ( recipeCopyFileNames.length !== 1 ) {
            return unknownResult(`Expected one recipe copy, found ${recipeCopyFileNames.length}.`);
        }

        const wrapperMatch = LEGACY_WRAPPER_FILE_NAME_PATTERN.exec(wrapperCopyFileNames[0]);
        const recipeMatch = LEGACY_RECIPE_FILE_NAME_PATTERN.exec(recipeCopyFileNames[0]);

        if ( !wrapperMatch || !recipeMatch ) {
            return unknownResult('The copied file names do not carry a run timestamp and tree folder.');
        }

        const [, wrapperTimestamp] = wrapperMatch;
        const [, recipePrefix, recipeTreeFolderName, recipeTimestamp] = recipeMatch;

        const unknownTreeResult = (reason: string) => ({
            ...unknownResult(reason),
            ...( this.isSafeFolderOrFileName(recipeTreeFolderName) ? { treeFolderNameHint: recipeTreeFolderName } : {} )
        });

        if ( wrapperTimestamp !== recipeTimestamp ) {
            return unknownTreeResult('The recipe copy and the wrapper copy name different runs.');
        }

        const recipeRunFolderName = `${recipePrefix}-${wrapperTimestamp}`;
        const matchingRun = knownRecipeRuns.find(knownRun => knownRun.runFolderName === recipeRunFolderName);

        if ( !matchingRun ) {
            return unknownTreeResult(`No recipe run folder named "${recipeRunFolderName}" was found.`);
        }

        if ( !this.isSafeFolderOrFileName(recipeTreeFolderName) || !matchingRun.treeFolderNames.includes(recipeTreeFolderName) ) {
            return unknownTreeResult(`The recipe run "${recipeRunFolderName}" has no tree folder named "${recipeTreeFolderName}".`);
        }

        return {
            status: 'linked',
            basis: 'inferred',
            recipeRunFolderName: recipeRunFolderName,
            recipeTreeFolderName: recipeTreeFolderName,
            reason: 'Inferred from the recipe and wrapper copies.'
        };

    }

    /*
        A data set's record counts read from the Collections API files it holds, for one written
        before datasetSource.json recorded them. One file per object, named for it; a file that is
        not JSON with a records array is listed rather than counted as zero, because zero is a
        count. Never throws, like readDatasetSource.
    */
    static countLegacyRecordsByObject(datasetFolderPath: string): ILegacyRecordCountResult {

        const collectionsApiFolderPath = path.join(datasetFolderPath, DATASET_COLLECTIONS_API_FOLDER_NAME);
        const recordCountsByObject: Record<string, number> = Object.create(null);
        const unreadableFileNames: string[] = [];

        this.readDirectoryEntries(collectionsApiFolderPath)
            .filter(collectionsApiEntry => collectionsApiEntry.isFile())
            .map(collectionsApiEntry => collectionsApiEntry.name)
            .sort()
            .forEach(collectionsApiFileName => {

                const fileNameMatch = COLLECTIONS_API_FILE_NAME_PATTERN.exec(collectionsApiFileName);
                if ( !fileNameMatch ) {
                    return;
                }

                try {
                    const parsedContent = JSON.parse(fs.readFileSync(path.join(collectionsApiFolderPath, collectionsApiFileName), 'utf8'));
                    if ( !Array.isArray(parsedContent?.records) ) {
                        unreadableFileNames.push(collectionsApiFileName);
                        return;
                    }
                    recordCountsByObject[fileNameMatch[1]] = parsedContent.records.length;
                } catch {
                    unreadableFileNames.push(collectionsApiFileName);
                }

            });

        return { recordCountsByObject, unreadableFileNames };

    }

    private static buildReadResult(status: DatasetSourceStatus, basis: IDatasetSourceReadResult['basis'], reason: string): IDatasetSourceReadResult {

        return {
            status: status,
            basis: basis,
            recipeRunFolderName: null,
            recipeTreeFolderName: null,
            reason: reason
        };

    }

    private static readDirectoryEntries(directoryPath: string): fs.Dirent[] {

        try {
            return fs.readdirSync(directoryPath, { withFileTypes: true });
        } catch {
            return [];
        }

    }

}
