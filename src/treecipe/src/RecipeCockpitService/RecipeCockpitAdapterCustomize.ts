import { RecipeCockpitAdapterState } from './RecipeCockpitAdapterState';
import { IRecipeCockpitBranchCustomizeStart, RecipeCockpitBranchCustomize } from './RecipeCockpitBranchCustomize';
import { RecipeCockpitDrawnModel } from './RecipeCockpitDrawnModel';
import { RecipeCockpitTreeSelectionStore } from './RecipeCockpitTreeSelectionStore';
import type {
    IRecipeCockpitObjectCountViewModel,
    IRecipeCockpitPanelState,
    IRecipeCockpitTreeViewModel
} from './RecipeCockpitViewModel';

/*
    "Create Treecipe from loaded records" on the Treecipe Adapter tab (#803): what the Customize
    modal starts with, and the counts the new tree is saved with, worked out from the one load the
    Adapter holds. An object the load read no records of starts removed, and so does a field it
    read that no loaded record fills. A field the load did not read, and an object it never reached,
    stay: not read is not empty. It reads no org, writes nothing and copies no value out of a record.
*/

export type HeldUpdaterRecords = NonNullable<typeof RecipeCockpitAdapterState.heldUpdaterRecords>;

export interface IRecipeCockpitAdapterCustomizePlan {
    start: IRecipeCockpitBranchCustomizeStart;
    // EACH KEPT OBJECT'S COUNT FROM THE LOAD, AS A CARD'S CHANGED COUNTS ARE KEPT; ONLY THE SAVE WRITES THEM
    objectCounts: IRecipeCockpitObjectCountViewModel[];
}

const NO_LOAD_HELD_ORG_LABEL = 'the org it was loaded from';

export class RecipeCockpitAdapterCustomize {

    /*
        The load the Adapter holds, if it was read for this card of the model on screen and from the
        org selected now; otherwise why not, worded for the reader. Every start and every save asks
        this again, so a load that went (panel reopened, another load, another org) is never used.
    */
    static findHeldLoad(panelState: IRecipeCockpitPanelState, tree: IRecipeCockpitTreeViewModel): { heldLoad: HeldUpdaterRecords } | { refusal: string } {

        const heldLoad = RecipeCockpitAdapterState.heldUpdaterRecords;
        const loadAgain = 'Load them again on the Treecipe Adapter tab.';

        if ( !heldLoad || heldLoad.workspaceRoot !== panelState.workspaceRoot || heldLoad.folderName !== tree.folderName ) {
            return { refusal: `no records of it are held: the panel was reopened or another tree's records were loaded since. ${loadAgain}` };
        }
        if ( heldLoad.renderSequence !== panelState.recipeDataMessage?.renderSequence ) {
            return { refusal: `the run on screen changed after its records were loaded. ${loadAgain}` };
        }
        if ( heldLoad.orgUsername !== panelState.dataOrgSelection?.orgDetail.username ) {
            return { refusal: `its records were loaded from another org than the one selected in Target Org Manager now. ${loadAgain}` };
        }
        if ( ( heldLoad.recordsByObjectApiName.get(heldLoad.parentObjectApiName)?.length ?? 0 ) === 0 ) {
            return { refusal: `the last load read no ${heldLoad.parentObjectApiName} records. Change its WHERE in step 1 and load again.` };
        }

        return { heldLoad: heldLoad };

    }

    static planStart(panelState: IRecipeCockpitPanelState, tree: IRecipeCockpitTreeViewModel): IRecipeCockpitAdapterCustomizePlan | { refusal: string } {

        const found = this.findHeldLoad(panelState, tree);
        if ( 'refusal' in found ) {
            return found;
        }

        const { heldLoad } = found;
        const { selectableObjectKeys } = panelState.treeHistoryAllowLists;
        const emptyObjectApiNames = this.listEmptyObjectApiNames(heldLoad)
            .filter(objectApiName => selectableObjectKeys.has(RecipeCockpitDrawnModel.buildSelectableObjectKey(tree.treeKey, objectApiName)));
        const emptyFieldApiNamesByObject = new Map<string, string[]>();
        heldLoad.recordsByObjectApiName.forEach((records, objectApiName) => {
            emptyFieldApiNamesByObject.set(objectApiName, this.listEmptyFieldApiNames(records, heldLoad.loadedFieldApiNamesByObjectApiName.get(objectApiName) ?? []));
        });
        const orgLabel = panelState.updaterRecordsMessage?.treeKey === tree.treeKey ? panelState.updaterRecordsMessage.orgLabel : NO_LOAD_HELD_ORG_LABEL;

        return {
            start: {
                removedObjectApiNames: emptyObjectApiNames,
                // A REMOVED OBJECT THE READER RESTORES SAYS IT HAD NO RECORDS IN THE LOAD, AS A BRANCH'S DOES (#768)
                noRecordObjectApiNames: emptyObjectApiNames,
                noRecordOrgLabel: orgLabel,
                removedFields: RecipeCockpitBranchCustomize.leaveOutKeptEmptyFields(panelState, tree, emptyObjectApiNames, emptyFieldApiNamesByObject),
                emptyFieldOrgLabel: orgLabel,
                ...( heldLoad.isTruncated ? { sampledRecordCount: RecipeCockpitAdapterState.readHeldUpdaterRecordCount() } : {} )
            },
            objectCounts: this.listLoadedObjectCounts(panelState, tree, heldLoad)
        };

    }

    // AN OBJECT THE LOAD READ WITH NO RECORDS, OR SKIPPED BECAUSE NOTHING WAS LOADED ABOVE IT; ONE NEVER REACHED (CAP, FAILURE, ABOVE THE PARENT) STAYS
    static listEmptyObjectApiNames(heldLoad: HeldUpdaterRecords): string[] {

        return heldLoad.prerequisiteGraph.objects
            .filter(graphObject => graphObject.loadState === 'read' && graphObject.loadedRecordCount === 0)
            .map(graphObject => graphObject.objectApiName);

    }

    /*
        The fields the load read that no loaded record fills: null, missing or ''. A field no record
        carries a key for at all (another casing, a relationship the answer left out) is not known to
        be empty, so it stays. Only whether a value is there is read, never the value.
    */
    static listEmptyFieldApiNames(records: readonly Record<string, unknown>[], loadedFieldApiNames: readonly string[]): string[] {

        if ( records.length === 0 ) {
            return [];
        }

        const isFilled = (value: unknown) => value !== null && value !== undefined && value !== '';

        return loadedFieldApiNames.filter(fieldApiName => {
            const isKeyAnswered = records.some(record => Object.prototype.hasOwnProperty.call(record, fieldApiName));
            return isKeyAnswered && !records.some(record => Object.prototype.hasOwnProperty.call(record, fieldApiName) && isFilled(record[fieldApiName]));
        });

    }

    /*
        Each kept object's count from the load (the issue's average per parent, rounded up): a friend,
        whose count is records PER parent record, gets its loaded records over its parent's; any other
        object gets every record loaded. An object with nothing loaded, an iteration, an object whose
        count parent had nothing loaded and a count the recipe does not write as one number keep the
        card's own.
    */
    static listLoadedObjectCounts(panelState: IRecipeCockpitPanelState, tree: IRecipeCockpitTreeViewModel, heldLoad: HeldUpdaterRecords): IRecipeCockpitObjectCountViewModel[] {

        const recipe = panelState.recipeDataMessage?.recipe;
        if ( !recipe ) {
            return [];
        }

        const objectsByApiName = RecipeCockpitTreeSelectionStore.buildObjectsByApiName(recipe);
        const loadedCount = (objectApiName: string) => heldLoad.recordsByObjectApiName.get(objectApiName)?.length ?? 0;
        const countedObjectApiNames = new Set<string>();
        const objectCounts: IRecipeCockpitObjectCountViewModel[] = [];

        tree.objects.forEach(treeObject => {

            const objectViewModel = objectsByApiName.get(treeObject.objectApiName);
            if ( treeObject.iterationNickname !== undefined || countedObjectApiNames.has(treeObject.objectApiName) || !objectViewModel || objectViewModel.recordCount === undefined ) {
                return;
            }
            countedObjectApiNames.add(treeObject.objectApiName);

            const objectRecordCount = loadedCount(treeObject.objectApiName);
            const countParentObjectApiName = objectViewModel.countParentObjectApiName;
            const parentRecordCount = countParentObjectApiName ? loadedCount(countParentObjectApiName) : 1;
            if ( objectRecordCount === 0 || parentRecordCount === 0 ) {
                return;
            }

            const count = Math.ceil(objectRecordCount / parentRecordCount);
            const nickname = RecipeCockpitTreeSelectionStore.readOccurrenceNickname(objectViewModel);
            // THE CARD'S CHANGED COUNT, NOT THE RECIPE'S count: LINE, IS WHAT A SAVE WOULD OTHERWISE WRITE
            const cardCount = tree.objectCounts?.find(objectCount => objectCount.objectApiName === treeObject.objectApiName && objectCount.nickname === nickname)?.count
                ?? objectViewModel.recordCount;
            if ( count === cardCount ) {
                return;
            }

            objectCounts.push({ objectApiName: treeObject.objectApiName, ...( nickname !== undefined ? { nickname: nickname } : {} ), count: count });

        });

        return objectCounts;

    }

}
