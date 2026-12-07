/*
    The branches of one relationship tree (#765): its shared objects, and the groups of objects
    that hang off them.

    This file imports NOTHING, like RecipeCockpitObjectSelection: the panel bundles it to draw the
    Branches tab, and the host calls the same copy to decide what a "Mark shared" click stores.

    Two objects are tied when one looks up to the other, in either direction; a self-lookup ties
    nothing. Take the shared objects out and the tree falls apart: each part still tied together is
    one branch, listed in the tree's insert order and named after its first object. An object that
    looks up to two parts ties them into one branch, until the reader marks it shared.

    An object is SUGGESTED as shared only when it has no parent in the tree and taking it out splits
    the part it is in into two or more. An object with a parent is never suggested, although removing it would also
    split the tree (Opportunity splits Account from OpportunityLineItem): that is every parent in a
    hierarchy, not what several hierarchies share. The reader marks those. As in
    RecipeCockpitObjectSelection, only a lookup to an object EARLIER in insert order is a parent, so
    Account ⇄ Contact leaves Account with none.
*/

export interface IBranchTreeObject {
    objectApiName: string;
    parentLookups: readonly { parentObjectApiName: string }[];
}

/*
    What the reader changed, and nothing the rule suggests by itself: a suggestion they never
    touched follows the tree when it is regenerated.
*/
export interface IBranchSharedChoices {
    markedSharedObjectApiNames: readonly string[];
    markedNotSharedObjectApiNames: readonly string[];
}

export type BranchSharedReason = 'suggested' | 'marked';

export interface ITreeBranchSharedObject {
    objectApiName: string;
    reason: BranchSharedReason;
    // HOW MANY BRANCHES HOLD AN OBJECT TIED TO THIS ONE
    branchCount: number;
}

export interface ITreeBranch {
    // ITS FIRST OBJECT IN INSERT ORDER
    branchName: string;
    objectApiNames: string[];
}

export interface ITreeBranches {
    sharedObjects: ITreeBranchSharedObject[];
    branches: ITreeBranch[];
    objectCount: number;
    // HOW MANY OBJECTS THE RULE SUGGESTS AND THE READER MARKED NOT SHARED
    turnedDownSuggestionCount: number;
}

export const NO_BRANCH_SHARED_CHOICES: IBranchSharedChoices = Object.freeze({
    markedSharedObjectApiNames: Object.freeze([] as string[]),
    markedNotSharedObjectApiNames: Object.freeze([] as string[])
});

interface IBranchLookupGraph {
    // EVERY OBJECT ONCE, IN INSERT ORDER: AN ITERATION OR A SELF-REFERENCE COPY IS THE OBJECT IT REPEATS
    objectApiNames: string[];
    tiedObjectApiNames: Map<string, Set<string>>;
    hasInsertOrderParent: Set<string>;
}

export class RecipeCockpitTreeBranches {

    static findBranches(treeObjects: readonly IBranchTreeObject[], sharedChoices: IBranchSharedChoices = NO_BRANCH_SHARED_CHOICES): ITreeBranches {

        const lookupGraph = this.buildLookupGraph(treeObjects);
        const suggested = new Set(this.listSuggestedSharedObjectApiNames(lookupGraph));
        const markedNotShared = new Set(sharedChoices.markedNotSharedObjectApiNames);
        const markedShared = new Set(sharedChoices.markedSharedObjectApiNames);
        const shared = new Set(lookupGraph.objectApiNames.filter(objectApiName => (
            ( suggested.has(objectApiName) || markedShared.has(objectApiName) ) && !markedNotShared.has(objectApiName)
        )));

        const branches = this.listParts(lookupGraph, shared).map(objectApiNames => ({ branchName: objectApiNames[0], objectApiNames: objectApiNames }));
        const branchIndexByObjectApiName = new Map<string, number>();
        branches.forEach((branch, branchIndex) => branch.objectApiNames.forEach(objectApiName => branchIndexByObjectApiName.set(objectApiName, branchIndex)));

        const sharedObjects: ITreeBranchSharedObject[] = lookupGraph.objectApiNames
            .filter(objectApiName => shared.has(objectApiName))
            .map(objectApiName => ({
                objectApiName: objectApiName,
                reason: suggested.has(objectApiName) ? 'suggested' : 'marked',
                branchCount: new Set([...( lookupGraph.tiedObjectApiNames.get(objectApiName) ?? [] )]
                    .map(tiedObjectApiName => branchIndexByObjectApiName.get(tiedObjectApiName))
                    .filter(branchIndex => branchIndex !== undefined)).size
            }));

        return {
            sharedObjects: sharedObjects,
            branches: branches,
            objectCount: lookupGraph.objectApiNames.length,
            turnedDownSuggestionCount: [...suggested].filter(objectApiName => markedNotShared.has(objectApiName)).length
        };

    }

    /*
        The reader's choices after one "Mark shared" or "Mark not shared". Only a choice that differs
        from the suggestion is kept, so undoing a mark leaves nothing stored, and a mark from before
        the tree was regenerated is dropped when it names an object the tree no longer lists or says
        what the rule now suggests. An object the tree does not list changes nothing.
    */
    static applySharedChoice(treeObjects: readonly IBranchTreeObject[], sharedChoices: IBranchSharedChoices, objectApiName: string, isShared: boolean): IBranchSharedChoices {

        const lookupGraph = this.buildLookupGraph(treeObjects);

        if ( !lookupGraph.tiedObjectApiNames.has(objectApiName) ) {
            return sharedChoices;
        }

        const suggested = new Set(this.listSuggestedSharedObjectApiNames(lookupGraph));
        const isOtherListedObject = (candidateObjectApiName: string) => candidateObjectApiName !== objectApiName && lookupGraph.tiedObjectApiNames.has(candidateObjectApiName);
        const markedShared = sharedChoices.markedSharedObjectApiNames.filter(markedObjectApiName => isOtherListedObject(markedObjectApiName) && !suggested.has(markedObjectApiName));
        const markedNotShared = sharedChoices.markedNotSharedObjectApiNames.filter(markedObjectApiName => isOtherListedObject(markedObjectApiName) && suggested.has(markedObjectApiName));

        if ( isShared && !suggested.has(objectApiName) ) {
            markedShared.push(objectApiName);
        }
        if ( !isShared && suggested.has(objectApiName) ) {
            markedNotShared.push(objectApiName);
        }

        return { markedSharedObjectApiNames: this.sortNames(markedShared), markedNotSharedObjectApiNames: this.sortNames(markedNotShared) };

    }

    /*
        The object a record count starts from (#766): the object the reader chose with "Count from
        here" (#797) while the tree still lists it, otherwise the first shared object in insert
        order, or the tree's first object when none is shared. One rule, so the panel names the root
        the host counts under. Undefined for a tree with no object.
    */
    static findCountRootObjectApiName(treeObjects: readonly IBranchTreeObject[], sharedChoices: IBranchSharedChoices = NO_BRANCH_SHARED_CHOICES,
                                      chosenRootObjectApiName?: string): string | undefined {

        return this.findCountRootOfBranches(this.findBranches(treeObjects, sharedChoices), chosenRootObjectApiName);
    }

    // THE SAME ROOT, FOR A CALLER THAT ALREADY HOLDS THE BRANCHES
    static findCountRootOfBranches(treeBranches: ITreeBranches, chosenRootObjectApiName?: string): string | undefined {

        const isChosenRootListed = chosenRootObjectApiName !== undefined && (
            treeBranches.sharedObjects.some(sharedObject => sharedObject.objectApiName === chosenRootObjectApiName)
            || treeBranches.branches.some(branch => branch.objectApiNames.includes(chosenRootObjectApiName)) );

        return isChosenRootListed ? chosenRootObjectApiName
            : treeBranches.sharedObjects[0]?.objectApiName ?? treeBranches.branches[0]?.objectApiNames[0];
    }

    /*
        What a recipe of ONE branch leaves out (#768): every object of the tree that is neither in
        the branch nor shared, in the tree's insert order. Nothing for an index the tree has no
        branch at.

        A kept object that has parents in the tree keeps one of them: a shared object the reader
        marked (Opportunity, under Account) is cut off with everything below it once its only
        parent is left out, and the recipe would hold nothing. The parent kept is the earliest in
        insert order, and its own parent after it, up to an object with none.
    */
    static listObjectsOutsideBranch(treeObjects: readonly IBranchTreeObject[], treeBranches: ITreeBranches, branchIndex: number): string[] | undefined {

        const branch = Number.isInteger(branchIndex) ? treeBranches.branches[branchIndex] : undefined;

        if ( !branch ) {
            return undefined;
        }

        const objectApiNames = this.listTreeObjectApiNames(treeObjects);
        const insertPositionByObjectApiName = new Map(objectApiNames.map((objectApiName, insertPosition) => [objectApiName, insertPosition]));
        const insertOrderParentsByObjectApiName = new Map<string, string[]>(objectApiNames.map(objectApiName => [objectApiName, []]));
        treeObjects.forEach(treeObject => treeObject.parentLookups.forEach(lookup => {
            const parentPosition = insertPositionByObjectApiName.get(lookup.parentObjectApiName);
            if ( parentPosition !== undefined && parentPosition < ( insertPositionByObjectApiName.get(treeObject.objectApiName) as number ) ) {
                ( insertOrderParentsByObjectApiName.get(treeObject.objectApiName) as string[] ).push(lookup.parentObjectApiName);
            }
        }));

        const keptObjectApiNames = new Set([...branch.objectApiNames, ...treeBranches.sharedObjects.map(sharedObject => sharedObject.objectApiName)]);
        const pendingObjectApiNames = [...keptObjectApiNames];

        while ( pendingObjectApiNames.length > 0 ) {
            const parentObjectApiNames = insertOrderParentsByObjectApiName.get(pendingObjectApiNames.pop() as string) as string[];
            if ( parentObjectApiNames.length > 0 && !parentObjectApiNames.some(parentObjectApiName => keptObjectApiNames.has(parentObjectApiName)) ) {
                const earliestParentObjectApiName = objectApiNames.find(objectApiName => parentObjectApiNames.includes(objectApiName)) as string;
                keptObjectApiNames.add(earliestParentObjectApiName);
                pendingObjectApiNames.push(earliestParentObjectApiName);
            }
        }

        return objectApiNames.filter(objectApiName => !keptObjectApiNames.has(objectApiName));

    }

    static listTreeObjectApiNames(treeObjects: readonly IBranchTreeObject[]): string[] {
        return this.buildLookupGraph(treeObjects).objectApiNames;
    }

    private static buildLookupGraph(treeObjects: readonly IBranchTreeObject[]): IBranchLookupGraph {

        const tiedObjectApiNames = new Map<string, Set<string>>();
        treeObjects.forEach(treeObject => {
            if ( !tiedObjectApiNames.has(treeObject.objectApiName) ) {
                tiedObjectApiNames.set(treeObject.objectApiName, new Set());
            }
        });

        const objectApiNames = [...tiedObjectApiNames.keys()];
        const insertPositionByObjectApiName = new Map(objectApiNames.map((objectApiName, insertPosition) => [objectApiName, insertPosition]));
        const hasInsertOrderParent = new Set<string>();

        treeObjects.forEach(treeObject => treeObject.parentLookups.forEach(lookup => {
            const parentPosition = insertPositionByObjectApiName.get(lookup.parentObjectApiName);
            if ( parentPosition === undefined || lookup.parentObjectApiName === treeObject.objectApiName ) {
                return;
            }
            ( tiedObjectApiNames.get(treeObject.objectApiName) as Set<string> ).add(lookup.parentObjectApiName);
            ( tiedObjectApiNames.get(lookup.parentObjectApiName) as Set<string> ).add(treeObject.objectApiName);
            if ( parentPosition < ( insertPositionByObjectApiName.get(treeObject.objectApiName) as number ) ) {
                hasInsertOrderParent.add(treeObject.objectApiName);
            }
        }));

        return { objectApiNames: objectApiNames, tiedObjectApiNames: tiedObjectApiNames, hasInsertOrderParent: hasInsertOrderParent };

    }

    /*
        One walk of the tree per object with no parent. A tree may already be in several parts (a
        run with no lookup data has one per object), so an object is suggested only when taking it
        out leaves MORE parts than the tree had: its own part fell into two or more.
    */
    private static listSuggestedSharedObjectApiNames(lookupGraph: IBranchLookupGraph): string[] {

        const partCount = this.listParts(lookupGraph, new Set()).length;

        return lookupGraph.objectApiNames.filter(objectApiName => (
            !lookupGraph.hasInsertOrderParent.has(objectApiName) && this.listParts(lookupGraph, new Set([objectApiName])).length > partCount
        ));

    }

    // WHAT IS LEFT TIED TOGETHER ONCE THE GIVEN OBJECTS ARE TAKEN OUT: EACH PART IN INSERT ORDER, THE PARTS BY THEIR FIRST OBJECT
    private static listParts(lookupGraph: IBranchLookupGraph, removedObjectApiNames: ReadonlySet<string>): string[][] {

        const partIndexByObjectApiName = new Map<string, number>();
        let partCount = 0;

        lookupGraph.objectApiNames.forEach(firstObjectApiName => {

            if ( removedObjectApiNames.has(firstObjectApiName) || partIndexByObjectApiName.has(firstObjectApiName) ) {
                return;
            }

            const partIndex = partCount++;
            const pending = [firstObjectApiName];
            partIndexByObjectApiName.set(firstObjectApiName, partIndex);

            while ( pending.length > 0 ) {
                ( lookupGraph.tiedObjectApiNames.get(pending.pop() as string) as Set<string> ).forEach(tiedObjectApiName => {
                    if ( !removedObjectApiNames.has(tiedObjectApiName) && !partIndexByObjectApiName.has(tiedObjectApiName) ) {
                        partIndexByObjectApiName.set(tiedObjectApiName, partIndex);
                        pending.push(tiedObjectApiName);
                    }
                });
            }

        });

        const parts: string[][] = Array.from({ length: partCount }, () => []);
        lookupGraph.objectApiNames.forEach(objectApiName => {
            const partIndex = partIndexByObjectApiName.get(objectApiName);
            if ( partIndex !== undefined ) {
                parts[partIndex].push(objectApiName);
            }
        });

        return parts;

    }

    private static sortNames(objectApiNames: readonly string[]): string[] {
        return [...new Set(objectApiNames)].sort((left, right) => ( left < right ? -1 : left > right ? 1 : 0 ));
    }

}
