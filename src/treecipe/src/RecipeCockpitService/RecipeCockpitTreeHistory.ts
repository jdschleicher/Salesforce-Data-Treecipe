import * as fs from 'fs';
import * as path from 'path';

import { DatasetSourceFakerService, DatasetSourceService, IDatasetListing, IKnownRecipeRun } from '../DatasetSourceService/DatasetSourceService';
import { DatasetInsertAttemptService, IDatasetLastInsertRead, InsertAttemptStatus } from '../DatasetInsertAttemptService/DatasetInsertAttemptService';
import { SfdxProjectService } from '../SfdxProjectService/SfdxProjectService';
import { RecipeCockpitAdaptedDataset } from './RecipeCockpitAdaptedDataset';
import {
    RECIPE_COCKPIT_CUSTOM_TREECIPE_FILE_NAME,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_MAX_FILE_BYTES,
    RecipeCockpitCustomTreecipe
} from './RecipeCockpitCustomTreecipe';
import { RecipeCockpitDatasetOrigin, RecipeCockpitDatasetSourceKind } from './RecipeCockpitDatasetOrigin';

const RUN_FOLDER_TIMESTAMP_PATTERN = /(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})$/;

// "2026-09-20T10-00-00": EVERY RUN FOLDER findKnownRecipeRuns LISTS ENDS IN ONE
const RUN_FOLDER_TIMESTAMP_LENGTH = 19;

const FAKER_JS_RUN_FOLDER_PREFIX = 'recipe-fakerjs-';

const RECIPE_FILE_EXTENSIONS = ['.yml', '.yaml'];

export const RECIPE_COCKPIT_UNMATCHED_DATASETS_NOTICE_SUFFIX = 'couldn\'t be matched to a recipe tree';

/*
    One Generate Treecipe run that wrote this tree's folder. There is no tab listing them since
    #265: they are what a data set's row names its version by -- "current version", "version of
    <date>" -- so run discovery stays while the Previous Versions tab is gone.
*/
export interface IRecipeCockpitTreeVersionViewModel {
    runFolderName: string;
    generatedAtLabel: string;
    fakerService: DatasetSourceFakerService;
    isCurrent: boolean;
}

export interface IRecipeCockpitDatasetRecordCountViewModel {
    objectApiName: string;
    recordCount: number;
}

export interface IRecipeCockpitDatasetRecordTypesViewModel {
    objectApiName: string;
    developerNames: string[];
}

/*
    How the newest insert of a data set ended (#469), as its row draws it. The counts are absent
    when the attempt could not be read; isOutcomeUnrecorded marks an attempt with no summary at all,
    whose status is "unknown", and isInterrupted one that threw before it ended. hasResultsFile draws
    "View results".
*/
export interface IRecipeCockpitDatasetLastInsertViewModel {
    status: InsertAttemptStatus;
    attemptedAtLabel: string;
    orgLabel?: string;
    savedRecordCount?: number;
    failedRecordCount?: number;
    isInterrupted?: true;
    isOutcomeUnrecorded?: true;
    hasResultsFile?: true;
    // THE ATTEMPT WAS A TREECIPE ADAPTER UPDATE (#810), SO THE ROW SAYS "updated" WHERE AN INSERT SAYS "inserted"; ABSENT OTHERWISE
    isAdapterUpdate?: true;
}

/*
    One data set made from this tree. runFolderName is null when only the TREE matched -- its run
    folder is gone, or its legacy copies disagree on which run -- and the panel tags it "version
    unknown". recordCounts is null when the data set predates datasetSource.json: its counts are
    read from its Collections API files when the reader expands it, not with the model.
*/
export interface IRecipeCockpitTreeDatasetViewModel {
    datasetFolderName: string;
    generatedAtLabel: string;
    fakerService: DatasetSourceFakerService;
    runFolderName: string | null;
    recordCounts: IRecipeCockpitDatasetRecordCountViewModel[] | null;
    // THE READER'S OWN NAME AND FAVORITE (#312), SET BY THE HOST AT POST TIME AND ONLY WHEN THEY HAVE ONE
    customName?: string;
    isFavorite?: boolean;
    // WHERE IT CAME FROM (#810): THE TREECIPE TAB, THE ADAPTER, A BRANCH, OR A BRANCH BY WAY OF THE ADAPTER; DRAWN AS A LABEL ON EVERY ROW
    sourceKind: RecipeCockpitDatasetSourceKind;
    // AN ADAPTER RUN THAT LEFT NOTHING IN THE ORG (#810): AN ENTRY WITH NO RECORD FILE, WHICH CANNOT BE INSERTED; ABSENT OTHERWISE
    hasNoRecords?: true;
    // THE RECORD TYPES ITS RECORDS CARRY (#621), UNLESS ONLY THE DEFAULT OF AN OBJECT WITH SEVERAL, IN THE ORDER datasetSource.json NAMES THEM; ABSENT WHEN IT NAMES NONE
    recordTypes?: IRecipeCockpitDatasetRecordTypesViewModel[];
    // ITS NEWEST INSERT (#469); ABSENT FOR A DATA SET NEVER INSERTED, WHICH DRAWS AS IT ALWAYS DID
    lastInsert?: IRecipeCockpitDatasetLastInsertViewModel;
}

export interface IRecipeCockpitTreeHistoryViewModel {
    versions: IRecipeCockpitTreeVersionViewModel[];
    datasets: IRecipeCockpitTreeDatasetViewModel[];
}

export interface IRecipeCockpitTreeHistoryTree {
    treeKey: string;
    folderName: string;
}

/*
    Host-only: where each name the model posts resolves on disk. The panel is handed names, never
    paths, and every one of these paths passed workspace containment when it was put here -- and
    is checked again when it is used.
*/
/*
    runFakerRecipeFilePathsByTreeKey holds the recipe file Run Faker runs for a tree: the one .yml
    the run on screen wrote to the tree's folder. A .yaml is left out because Run Faker by Recipe
    refuses one handed to it by path.
*/
export interface IRecipeCockpitTreeHistoryTargets {
    datasetFolderPathsByName: Map<string, string>;
    runFakerRecipeFilePathsByTreeKey: Map<string, string>;
    // THE RESULTS FILE OF EACH DATA SET'S NEWEST INSERT (#469), BY DATA SET FOLDER NAME
    insertResultsFilePathsByDatasetFolderName: Map<string, string>;
}

export interface IRecipeCockpitTreeHistoryBuild {
    historiesByTreeKey: Map<string, IRecipeCockpitTreeHistoryViewModel>;
    unmatchedDatasetCount: number;
    targets: IRecipeCockpitTreeHistoryTargets;
}

// ONE DATA SET AN ACTION JUST WROTE, AS EVERY CARD IT JOINS LISTS IT (#226)
export interface IRecipeCockpitAddedDataset {
    dataset: IRecipeCockpitTreeDatasetViewModel;
    treeKeys: string[];
    datasetFolderPath: string;
    insertResultsFilePath?: string;
}

export class RecipeCockpitTreeHistory {

    static buildEmptyTargets(): IRecipeCockpitTreeHistoryTargets {

        return { datasetFolderPathsByName: new Map(), runFakerRecipeFilePathsByTreeKey: new Map(), insertResultsFilePathsByDatasetFolderName: new Map() };

    }

    static readFakerServiceOfRun(runFolderName: string): DatasetSourceFakerService {

        return runFolderName.startsWith(FAKER_JS_RUN_FOLDER_PREFIX) ? 'faker-js' : 'snowfakery';

    }

    // "2026-09-20T10-00-00" AT THE END OF A RUN OR DATA SET FOLDER NAME, AS THE RUN SELECTOR WRITES IT
    static formatTimestampLabel(folderTimestamp: string): string {

        const timestampMatch = RUN_FOLDER_TIMESTAMP_PATTERN.exec(folderTimestamp);

        if ( !timestampMatch ) {
            return folderTimestamp;
        }

        const [, folderDate, folderHours, folderMinutes, folderSeconds] = timestampMatch;
        return `${folderDate} ${folderHours}:${folderMinutes}:${folderSeconds} UTC`;

    }

    /*
        Newest first by the timestamp SUFFIX: a name sort would rank every "recipe-fakerjs-" run
        above every "recipe-" one. Run folder names are unique, so a tie in time is broken by name
        with "<" -- a fixed order, never the machine's locale.
    */
    static compareRunFolderNamesNewestFirst(firstRunFolderName: string, secondRunFolderName: string): number {

        const firstTimestamp = firstRunFolderName.slice(-RUN_FOLDER_TIMESTAMP_LENGTH);
        const secondTimestamp = secondRunFolderName.slice(-RUN_FOLDER_TIMESTAMP_LENGTH);

        if ( firstTimestamp !== secondTimestamp ) {
            return firstTimestamp < secondTimestamp ? 1 : -1;
        }

        return firstRunFolderName < secondRunFolderName ? -1 : 1;

    }

    static compareDatasetsNewestFirst(firstListing: IDatasetListing, secondListing: IDatasetListing): number {

        const firstDetail = firstListing.folderNameDetail;
        const secondDetail = secondListing.folderNameDetail;

        if ( firstDetail.timestamp !== secondDetail.timestamp ) {
            return firstDetail.timestamp < secondDetail.timestamp ? 1 : -1;
        }

        // THE FIRST FOLDER OF A SECOND HAS NO SUFFIX, AND "-2" CAME AFTER IT
        const collisionDifference = Number(secondDetail.collisionSuffix) - Number(firstDetail.collisionSuffix);

        if ( collisionDifference !== 0 ) {
            return collisionDifference;
        }

        return firstListing.datasetFolderName < secondListing.datasetFolderName ? -1 : 1;

    }

    /*
        Which tree each data set belongs to, as a pure function of what is on disk.

        A data set is placed under a tree only by the tree's FOLDER NAME, which is the one identity a
        tree keeps across runs. Linked, it is tagged with its run; "unknown" with a tree folder still
        named, it is placed with its version unknown. Anything else -- no source, an unreadable one,
        a recipe outside any tree, or a tree that is not one of these cards -- is counted once as
        unmatched rather than guessed onto a card.
    */
    static groupTreeHistories(knownRecipeRuns: IKnownRecipeRun[],
                                datasetListings: IDatasetListing[],
                                trees: IRecipeCockpitTreeHistoryTree[],
                                currentRunFolderName: string,
                                lastInsertsByDatasetFolderName: ReadonlyMap<string, IDatasetLastInsertRead> = new Map(),
                                isBranchTree: (runFolderName: string, treeFolderName: string) => boolean = () => false): { historiesByTreeKey: Map<string, IRecipeCockpitTreeHistoryViewModel>; unmatchedDatasetCount: number } {

        const historiesByTreeKey = new Map<string, IRecipeCockpitTreeHistoryViewModel>();
        const treeKeysByFolderName = new Map<string, string[]>();

        trees.forEach(tree => {

            const isTreeFolderInCurrentRun = knownRecipeRuns.some(knownRun => (
                knownRun.runFolderName === currentRunFolderName && knownRun.treeFolderNames.includes(tree.folderName)
            ));

            // A CARD WITH NO TREE FOLDER IN THE RUN ON SCREEN HAS NO VERSIONS TO LINE UP -- THE UNGROUPED CARD, OR A RECIPE FILE WITH NO FOLDER
            if ( !tree.folderName || !isTreeFolderInCurrentRun ) {
                return;
            }

            const versions = knownRecipeRuns
                .filter(knownRun => knownRun.treeFolderNames.includes(tree.folderName))
                .map(knownRun => knownRun.runFolderName)
                .sort((firstRunFolderName, secondRunFolderName) => this.compareRunFolderNamesNewestFirst(firstRunFolderName, secondRunFolderName))
                .map(runFolderName => ({
                    runFolderName: runFolderName,
                    generatedAtLabel: this.formatTimestampLabel(runFolderName),
                    fakerService: this.readFakerServiceOfRun(runFolderName),
                    isCurrent: runFolderName === currentRunFolderName
                }));

            historiesByTreeKey.set(tree.treeKey, { versions: versions, datasets: [] });

            const treeKeys = treeKeysByFolderName.get(tree.folderName) ?? [];
            treeKeys.push(tree.treeKey);
            treeKeysByFolderName.set(tree.folderName, treeKeys);

        });

        let unmatchedDatasetCount = 0;

        [...datasetListings].sort((firstListing, secondListing) => this.compareDatasetsNewestFirst(firstListing, secondListing)).forEach(datasetListing => {

            const datasetSourceRead = datasetListing.source;
            const isLinkedToTree = datasetSourceRead.status === 'linked' && datasetSourceRead.recipeTreeFolderName !== null;
            const treeFolderName = isLinkedToTree
                ? datasetSourceRead.recipeTreeFolderName
                : datasetSourceRead.status === 'unknown' ? datasetSourceRead.treeFolderNameHint : undefined;
            const treeKeys = treeFolderName ? treeKeysByFolderName.get(treeFolderName) : undefined;

            if ( !treeKeys ) {
                unmatchedDatasetCount++;
                return;
            }

            const recordCountsByObject = datasetSourceRead.datasetSource?.recordCountsByObject;
            const runFolderName = isLinkedToTree ? datasetSourceRead.recipeRunFolderName : null;
            const isAdapterWritten = datasetListing.folderNameDetail.adaptedFromName !== undefined && datasetSourceRead.datasetSource?.origin === 'adapt';
            // A BRANCH IS RECORDED BY THE ADAPTER'S RUN, OR BY THE CUSTOM TREE THE DATA SET WAS MADE FROM, IN THE RUN IT WAS MADE IN
            const isFromBranch = datasetSourceRead.datasetSource?.adaptation?.branchRootObjectApiName !== undefined
                                    || ( runFolderName !== null && isBranchTree(runFolderName, treeFolderName) );
            const hasNoRecords = isAdapterWritten && recordCountsByObject !== undefined && Object.values(recordCountsByObject).every(recordCount => recordCount === 0);
            const lastInsertRead = lastInsertsByDatasetFolderName.get(datasetListing.datasetFolderName);
            const recordTypesByObject = datasetSourceRead.datasetSource?.recordTypesByObject;

            const datasetViewModel: IRecipeCockpitTreeDatasetViewModel = {
                datasetFolderName: datasetListing.datasetFolderName,
                generatedAtLabel: this.formatTimestampLabel(datasetListing.folderNameDetail.timestamp),
                // AN ADAPTED NAME CARRIES NO BACKEND: ITS SOURCE FILE DOES, AND ITS RUN DOES WHEN THE FILE IS GONE
                fakerService: datasetListing.folderNameDetail.fakerService
                                ?? datasetSourceRead.datasetSource?.fakerService
                                ?? this.readFakerServiceOfRun(runFolderName ?? ''),
                runFolderName: runFolderName,
                recordCounts: recordCountsByObject ? this.toRecordCountViewModels(recordCountsByObject) : null,
                sourceKind: RecipeCockpitDatasetOrigin.findSourceKind({ isAdapterWritten: isAdapterWritten, isFromBranch: isFromBranch }),
                ...( hasNoRecords ? { hasNoRecords: true as const } : {} ),
                ...( recordTypesByObject ? { recordTypes: Object.entries(recordTypesByObject).map(([objectApiName, developerNames]) => ({ objectApiName: objectApiName, developerNames: [...developerNames] })) } : {} ),
                ...( lastInsertRead ? { lastInsert: this.toLastInsertViewModel(lastInsertRead) } : {} )
            };

            treeKeys.forEach(treeKey => historiesByTreeKey.get(treeKey).datasets.push(datasetViewModel));

        });

        return { historiesByTreeKey, unmatchedDatasetCount };

    }

    static toLastInsertViewModel(lastInsertRead: IDatasetLastInsertRead): IRecipeCockpitDatasetLastInsertViewModel {

        const { lastInsert } = lastInsertRead;

        return {
            status: lastInsert.status,
            attemptedAtLabel: this.formatTimestampLabel(lastInsert.attemptTimestamp),
            ...( lastInsert.orgLabel !== undefined ? { orgLabel: lastInsert.orgLabel } : {} ),
            ...( lastInsert.savedRecordCount !== undefined ? { savedRecordCount: lastInsert.savedRecordCount } : {} ),
            ...( lastInsert.failedRecordCount !== undefined ? { failedRecordCount: lastInsert.failedRecordCount } : {} ),
            ...( lastInsert.isInterrupted ? { isInterrupted: true as const } : {} ),
            ...( lastInsert.isOutcomeUnrecorded ? { isOutcomeUnrecorded: true as const } : {} ),
            ...( lastInsert.adapterStep === 'adapterUpdate' ? { isAdapterUpdate: true as const } : {} ),
            ...( lastInsertRead.resultsFilePath !== undefined ? { hasResultsFile: true as const } : {} )
        };

    }

    /*
        Each data set's newest insert, read from its InsertAttempts folder. A results file is kept
        only while it is inside the workspace, so a row never offers one the host would not open.
    */
    static readLastInserts(datasetListings: IDatasetListing[], isContained: (candidatePath: string) => boolean): Map<string, IDatasetLastInsertRead> {

        const lastInsertsByDatasetFolderName = new Map<string, IDatasetLastInsertRead>();

        datasetListings.forEach(datasetListing => {
            const lastInsertRead = DatasetInsertAttemptService.readLatestAttempt(datasetListing.datasetFolderPath);
            if ( !lastInsertRead ) {
                return;
            }
            const isResultsFileUsable = lastInsertRead.resultsFilePath !== undefined && isContained(lastInsertRead.resultsFilePath);
            lastInsertsByDatasetFolderName.set(datasetListing.datasetFolderName, isResultsFileUsable
                ? lastInsertRead
                : { lastInsert: lastInsertRead.lastInsert });
        });

        return lastInsertsByDatasetFolderName;

    }

    /*
        Whether a tree folder of a run was saved by "Customize from this branch" (#768, #810): its
        customTreecipe.json names the branch. Only a custom- folder is read, once per folder, never
        through a link, and only inside the workspace; anything else is no branch tree.
    */
    static buildBranchTreeReader(generatedRecipesFolderPath: string, isContained: (candidatePath: string) => boolean): (runFolderName: string, treeFolderName: string) => boolean {

        const isBranchTreeByFolderPath = new Map<string, boolean>();

        return (runFolderName, treeFolderName) => {

            if ( !RecipeCockpitCustomTreecipe.isCustomTreeFolderName(treeFolderName) ) {
                return false;
            }

            const definitionFilePath = path.join(generatedRecipesFolderPath, runFolderName, treeFolderName, RECIPE_COCKPIT_CUSTOM_TREECIPE_FILE_NAME);
            const knownAnswer = isBranchTreeByFolderPath.get(definitionFilePath);
            if ( knownAnswer !== undefined ) {
                return knownAnswer;
            }

            let isBranchTree = false;
            try {
                const definitionFileStats = fs.lstatSync(definitionFilePath);
                isBranchTree = isContained(definitionFilePath)
                    && definitionFileStats.isFile()
                    && definitionFileStats.size <= RECIPE_COCKPIT_CUSTOM_TREECIPE_MAX_FILE_BYTES
                    && RecipeCockpitCustomTreecipe.readDefinition(fs.readFileSync(definitionFilePath, 'utf8'))?.branchRootObjectApiName !== undefined;
            } catch {
                isBranchTree = false;
            }

            isBranchTreeByFolderPath.set(definitionFilePath, isBranchTree);
            return isBranchTree;

        };

    }

    static toRecordCountViewModels(recordCountsByObject: Record<string, number>): IRecipeCockpitDatasetRecordCountViewModel[] {

        return Object.keys(recordCountsByObject)
            .sort()
            .map(objectApiName => ({ objectApiName: objectApiName, recordCount: recordCountsByObject[objectApiName] }));

    }

    static buildUnmatchedDatasetsNotice(unmatchedDatasetCount: number): string {

        return `${unmatchedDatasetCount} ${unmatchedDatasetCount === 1 ? 'data set' : 'data sets'} ${RECIPE_COCKPIT_UNMATCHED_DATASETS_NOTICE_SUFFIX}.`;

    }

    /*
        The recipe file a run wrote for one tree: the single recipe in the tree's folder. A folder
        with none, or with more than one, has no file Run Faker could honestly call "this tree's recipe".
    */
    static findTreeRecipeFilePath(treeFolderPath: string): string | undefined {

        let treeFolderEntries: fs.Dirent[];

        try {
            treeFolderEntries = fs.readdirSync(treeFolderPath, { withFileTypes: true });
        } catch {
            return undefined;
        }

        const recipeFileNames = treeFolderEntries
            // AN ADAPTED RECIPE (#448) IS A SIDE FILE, NEVER THE TREE'S RECIPE
            .filter(treeFolderEntry => treeFolderEntry.isFile()
                                        && RECIPE_FILE_EXTENSIONS.includes(path.extname(treeFolderEntry.name).toLowerCase())
                                        && !RecipeCockpitAdaptedDataset.isAdaptedRecipeFileName(treeFolderEntry.name))
            .map(treeFolderEntry => treeFolderEntry.name);

        return recipeFileNames.length === 1 ? path.join(treeFolderPath, recipeFileNames[0]) : undefined;

    }

    /*
        Every tree's versions and data sets, read from disk, with the host-only targets each name in
        them resolves to. Costs directory listings and each data set's small datasetSource.json --
        no wrapper is opened here. A path that resolves outside the workspace is left out of the
        targets, which leaves its data set out of the history and its tree with no Run Faker recipe.
    */
    static buildTreeHistories(generatedRecipesFolderPath: string,
                                fakeDataSetsFolderPath: string,
                                workspaceRoot: string,
                                currentRunFolderName: string,
                                trees: IRecipeCockpitTreeHistoryTree[]): IRecipeCockpitTreeHistoryBuild {

        const resolvedWorkspaceRoot = path.resolve(workspaceRoot);
        const isContained = (candidatePath: string) => SfdxProjectService.isPathContainedInWorkspace(path.resolve(candidatePath), resolvedWorkspaceRoot);

        const knownRecipeRuns = DatasetSourceService.findKnownRecipeRuns(generatedRecipesFolderPath);
        const datasetListings = DatasetSourceService.findDatasets(fakeDataSetsFolderPath, knownRecipeRuns)
            .filter(datasetListing => isContained(datasetListing.datasetFolderPath));

        const lastInsertsByDatasetFolderName = this.readLastInserts(datasetListings, isContained);
        const groupedHistories = this.groupTreeHistories(knownRecipeRuns, datasetListings, trees, currentRunFolderName, lastInsertsByDatasetFolderName,
                                                         this.buildBranchTreeReader(generatedRecipesFolderPath, isContained));
        const targets = this.buildEmptyTargets();

        datasetListings.forEach(datasetListing => targets.datasetFolderPathsByName.set(datasetListing.datasetFolderName, datasetListing.datasetFolderPath));
        lastInsertsByDatasetFolderName.forEach((lastInsertRead, datasetFolderName) => {
            if ( lastInsertRead.resultsFilePath !== undefined ) {
                targets.insertResultsFilePathsByDatasetFolderName.set(datasetFolderName, lastInsertRead.resultsFilePath);
            }
        });

        trees.forEach(tree => {

            const treeHistory = groupedHistories.historiesByTreeKey.get(tree.treeKey);

            if ( !treeHistory ) {
                return;
            }

            const currentRecipeFilePath = this.findTreeRecipeFilePath(path.join(generatedRecipesFolderPath, currentRunFolderName, tree.folderName));

            if ( currentRecipeFilePath && path.extname(currentRecipeFilePath) === '.yml' && isContained(currentRecipeFilePath) ) {
                targets.runFakerRecipeFilePathsByTreeKey.set(tree.treeKey, currentRecipeFilePath);
            }

        });

        return {
            historiesByTreeKey: groupedHistories.historiesByTreeKey,
            unmatchedDatasetCount: groupedHistories.unmatchedDatasetCount,
            targets: targets
        };

    }

    /*
        One data set folder an action just wrote, placed by groupTreeHistories -- the rule a reload
        places it by -- so a partial update and a reload cannot disagree on which cards list it.
        Undefined when the folder is not a data set name, is not a folder inside the workspace, or
        joins none of these cards: the caller reloads the run instead.
    */
    static buildAddedDataset(datasetFolderPath: string,
                                generatedRecipesFolderPath: string,
                                workspaceRoot: string,
                                currentRunFolderName: string,
                                trees: IRecipeCockpitTreeHistoryTree[]): IRecipeCockpitAddedDataset | undefined {

        const datasetFolderName = path.basename(datasetFolderPath);
        const folderNameDetail = DatasetSourceService.parseDatasetFolderName(datasetFolderName);
        const isContainedFolder = SfdxProjectService.isExistingDirectory(datasetFolderPath)
                                    && SfdxProjectService.isPathContainedInWorkspace(path.resolve(datasetFolderPath), path.resolve(workspaceRoot));

        if ( !folderNameDetail || !isContainedFolder ) {
            return undefined;
        }

        const knownRecipeRuns = DatasetSourceService.findKnownRecipeRuns(generatedRecipesFolderPath);
        const datasetListing: IDatasetListing = {
            datasetFolderName: datasetFolderName,
            datasetFolderPath: datasetFolderPath,
            folderNameDetail: folderNameDetail,
            source: DatasetSourceService.readDatasetSource(datasetFolderPath, knownRecipeRuns)
        };

        const resolvedWorkspaceRoot = path.resolve(workspaceRoot);
        const isContained = (candidatePath: string) => SfdxProjectService.isPathContainedInWorkspace(path.resolve(candidatePath), resolvedWorkspaceRoot);
        const lastInsertsByDatasetFolderName = this.readLastInserts([datasetListing], isContained);
        const { historiesByTreeKey } = this.groupTreeHistories(knownRecipeRuns, [datasetListing], trees, currentRunFolderName, lastInsertsByDatasetFolderName,
                                                               this.buildBranchTreeReader(generatedRecipesFolderPath, isContained));
        const insertResultsFilePath = lastInsertsByDatasetFolderName.get(datasetFolderName)?.resultsFilePath;
        const treeKeys = trees
            .map(tree => tree.treeKey)
            .filter(treeKey => historiesByTreeKey.get(treeKey)?.datasets.length === 1);

        if ( treeKeys.length === 0 ) {
            return undefined;
        }

        return {
            dataset: historiesByTreeKey.get(treeKeys[0]).datasets[0],
            treeKeys: treeKeys,
            datasetFolderPath: datasetFolderPath,
            ...( insertResultsFilePath !== undefined ? { insertResultsFilePath } : {} )
        };

    }

}
