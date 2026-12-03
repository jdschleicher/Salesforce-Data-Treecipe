/*
    What a record count says about a tree's branches (#767): which branches hold data under the
    same root records, and which record type or picklist value of the root goes with a branch.
    Imports nothing, so the panel bundles it and the host calls the same copy.

    A count samples the root object's records. Each sampled record has a POSITION (0, 1, 2…), and
    every counted object lists the positions it holds data under. A branch's root records are the
    positions any of its objects lists.
*/

// TWO BRANCHES TRAVEL TOGETHER WHEN THE ROOT RECORDS THEY SHARE ARE AT LEAST THIS SHARE OF THE ROOT RECORDS EITHER HOLDS DATA UNDER
export const RECIPE_COCKPIT_BRANCH_TRAVELS_TOGETHER_SHARE = 0.8;

/*
    A value EXPLAINS a branch when at least this share of the branch's root records have it, and
    fewer than this share of all sampled root records do: a value nearly every record has tells no
    branch from another.
*/
export const RECIPE_COCKPIT_BRANCH_EXPLAINING_VALUE_SHARE = 0.9;

// A BRANCH UNDER FEWER SAMPLED ROOT RECORDS THAN THIS MAKES NO CLAIM
export const RECIPE_COCKPIT_BRANCH_AFFINITY_MIN_ROOT_RECORDS = 10;

export type BranchRootValueKind = 'recordType' | 'picklist';

// ONE FIELD OF THE ROOT OBJECT READ WITH THE SAMPLE: EACH VALUE IT HELD, AND THE SAMPLED ROOT RECORDS THAT HELD IT
export interface IBranchRootValueField {
    kind: BranchRootValueKind;
    // THE PICKLIST'S API NAME; EMPTY FOR THE RECORD TYPE
    fieldApiName: string;
    values: readonly { value: string; rootPositions: readonly number[] }[];
}

export interface IBranchAffinityCount {
    // HOW MANY ROOT RECORDS THE COUNT SAMPLED
    sampledRootCount: number;
    rootValueFields: readonly IBranchRootValueField[];
    // PER COUNTED OBJECT: THE SAMPLED ROOT RECORDS IT HOLDS DATA UNDER. isPartial: READ UNDER A PART OF THE RECORDS ABOVE IT, SO MORE MAY HOLD DATA
    objectRootSets: ReadonlyMap<string, { rootPositions: readonly number[]; isPartial: boolean }>;
}

export interface IBranchExplainingValue {
    // WHERE THE VALUE IS IN THE COUNT'S rootValueFields: WHAT THE PANEL POSTS BACK, NEVER THE VALUE ITSELF
    valueFieldIndex: number;
    valueIndex: number;
    kind: BranchRootValueKind;
    fieldApiName: string;
    value: string;
    // WHOLE PERCENT OF THE BRANCH'S ROOT RECORDS THAT HAVE THE VALUE, ROUNDED DOWN
    sharePercent: number;
}

export interface IBranchAffinity {
    branchName: string;
    rootRecordCount: number;
    // UNDER THE MINIMUM: NOTHING BELOW IS CLAIMED
    isTooFew: boolean;
    /*
        One of its objects was read under a part of the records above it (the count's Id cap), so
        its root records are "at least", and a part chosen by the order the org answered in. Shares
        of such a part can name a value the whole would not, so nothing below is claimed either.
    */
    isPartial: boolean;
    travelsWith: { branchName: string; sharedPercent: number }[];
    explainingValue?: IBranchExplainingValue;
}

export class RecipeCockpitBranchAffinity {

    /*
        One answer per branch, in the branches' order. A branch travels with each other branch
        whose root records overlap its own enough; the value that explains it is the one with the
        largest share, the first field and value winning a tie. A branch under too few root
        records, or not read whole, claims nothing and is not travelled with.
    */
    static describeBranches(branches: readonly { branchName: string; objectApiNames: readonly string[] }[], affinityCount: IBranchAffinityCount): IBranchAffinity[] {

        const branchRootSets = branches.map(branch => this.findBranchRootSet(branch.objectApiNames, affinityCount));

        return branches.map((branch, branchIndex) => {

            const rootSet = branchRootSets[branchIndex];
            const isTooFew = rootSet.rootPositions.size < RECIPE_COCKPIT_BRANCH_AFFINITY_MIN_ROOT_RECORDS;
            const branchAffinity: IBranchAffinity = {
                branchName: branch.branchName,
                rootRecordCount: rootSet.rootPositions.size,
                isTooFew: isTooFew,
                isPartial: rootSet.isPartial,
                travelsWith: []
            };

            if ( isTooFew || rootSet.isPartial ) {
                return branchAffinity;
            }

            branches.forEach((otherBranch, otherBranchIndex) => {

                const otherRootPositions = branchRootSets[otherBranchIndex].rootPositions;
                if ( otherBranchIndex === branchIndex || branchRootSets[otherBranchIndex].isPartial
                        || otherRootPositions.size < RECIPE_COCKPIT_BRANCH_AFFINITY_MIN_ROOT_RECORDS ) {
                    return;
                }

                const sharedCount = this.countShared(rootSet.rootPositions, otherRootPositions);
                const eitherCount = rootSet.rootPositions.size + otherRootPositions.size - sharedCount;

                if ( sharedCount / eitherCount >= RECIPE_COCKPIT_BRANCH_TRAVELS_TOGETHER_SHARE ) {
                    branchAffinity.travelsWith.push({ branchName: otherBranch.branchName, sharedPercent: Math.floor(100 * sharedCount / eitherCount) });
                }

            });

            const explainingValue = this.findExplainingValue(rootSet.rootPositions, affinityCount);
            if ( explainingValue ) {
                branchAffinity.explainingValue = explainingValue;
            }

            return branchAffinity;

        });

    }

    /*
        A tree's answers. With no shared object its branches are separate parts of the tree, not
        data under the same root records, so nothing is said about them.
    */
    static describeTreeBranches(treeBranches: { sharedObjects: readonly unknown[]; branches: readonly { branchName: string; objectApiNames: readonly string[] }[] },
                                affinityCount: IBranchAffinityCount): IBranchAffinity[] {
        return treeBranches.sharedObjects.length > 0 ? this.describeBranches(treeBranches.branches, affinityCount) : [];
    }

    private static findBranchRootSet(objectApiNames: readonly string[], affinityCount: IBranchAffinityCount): { rootPositions: Set<number>; isPartial: boolean } {

        const rootPositions = new Set<number>();
        let isPartial = false;

        objectApiNames.forEach(objectApiName => {
            const objectRootSet = affinityCount.objectRootSets.get(objectApiName);
            if ( !objectRootSet ) {
                return;
            }
            objectRootSet.rootPositions.forEach(rootPosition => rootPositions.add(rootPosition));
            isPartial = isPartial || objectRootSet.isPartial;
        });

        return { rootPositions: rootPositions, isPartial: isPartial };

    }

    private static findExplainingValue(branchRootPositions: ReadonlySet<number>, affinityCount: IBranchAffinityCount): IBranchExplainingValue | undefined {

        let explainingValue: IBranchExplainingValue | undefined;
        let largestShare = 0;

        affinityCount.rootValueFields.forEach((rootValueField, valueFieldIndex) => {
            rootValueField.values.forEach((rootValue, valueIndex) => {

                const shareOfBranch = this.countShared(branchRootPositions, new Set(rootValue.rootPositions)) / branchRootPositions.size;
                const shareOfSample = rootValue.rootPositions.length / affinityCount.sampledRootCount;

                if ( shareOfBranch >= RECIPE_COCKPIT_BRANCH_EXPLAINING_VALUE_SHARE && shareOfSample < RECIPE_COCKPIT_BRANCH_EXPLAINING_VALUE_SHARE && shareOfBranch > largestShare ) {
                    largestShare = shareOfBranch;
                    explainingValue = {
                        valueFieldIndex: valueFieldIndex,
                        valueIndex: valueIndex,
                        kind: rootValueField.kind,
                        fieldApiName: rootValueField.fieldApiName,
                        value: rootValue.value,
                        sharePercent: Math.floor(100 * shareOfBranch)
                    };
                }

            });
        });

        return explainingValue;

    }

    private static countShared(rootPositions: ReadonlySet<number>, otherRootPositions: ReadonlySet<number>): number {

        let sharedCount = 0;
        rootPositions.forEach(rootPosition => {
            if ( otherRootPositions.has(rootPosition) ) {
                sharedCount++;
            }
        });

        return sharedCount;

    }

}
