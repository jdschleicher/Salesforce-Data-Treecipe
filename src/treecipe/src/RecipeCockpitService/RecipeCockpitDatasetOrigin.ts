/*
    Where a data set on the Previously Used Data Sets tab came from (#810): the Treecipe tab, the
    Treecipe Adapter, a branch of the Branches tab, or a branch by way of the Adapter. The host
    works the kind out from what the data set and its tree record; the panel draws the kind's label.
    It imports nothing, so the panel bundle can import it.
*/

export type RecipeCockpitDatasetSourceKind = 'branchAdapter' | 'adapter' | 'branch' | 'treecipe';

export interface IDatasetSourceFacts {
    // ITS datasetSource.json SAYS origin "adapt": A TREECIPE ADAPTER UPDATE OR INSERT WROTE IT
    isAdapterWritten: boolean;
    // ITS ADAPTER LOAD USED A BRANCH'S PARENT QUERY (#767), OR ITS TREE WAS SAVED BY "Customize from this branch" (#768)
    isFromBranch: boolean;
}

interface IDatasetSourceRule {
    sourceKind: RecipeCockpitDatasetSourceKind;
    label: string;
    reason: string;
    isMatch(facts: IDatasetSourceFacts): boolean;
}

// IN ORDER, THE FIRST THAT MATCHES: A DATA SET WRITTEN BEFORE ANY OF THIS WAS RECORDED FALLS THROUGH TO Adapter OR Treecipe
export const DATASET_SOURCE_RULES: readonly IDatasetSourceRule[] = Object.freeze([
    {
        sourceKind: 'branchAdapter',
        label: 'Branch · Adapter',
        reason: 'The Treecipe Adapter wrote this data set from records loaded with a branch\'s parent query.',
        isMatch: (facts: IDatasetSourceFacts) => facts.isAdapterWritten && facts.isFromBranch
    },
    {
        sourceKind: 'adapter',
        label: 'Adapter',
        reason: 'The Treecipe Adapter wrote this data set from an update or an insert of new records.',
        isMatch: (facts: IDatasetSourceFacts) => facts.isAdapterWritten
    },
    {
        sourceKind: 'branch',
        label: 'Branch',
        reason: 'Made from a Treecipe saved by "Customize from this branch" on the Branches tab.',
        isMatch: (facts: IDatasetSourceFacts) => facts.isFromBranch
    },
    {
        sourceKind: 'treecipe',
        label: 'Treecipe',
        reason: 'Made from this Treecipe\'s recipe.',
        isMatch: () => true
    }
]);

export class RecipeCockpitDatasetOrigin {

    static findSourceKind(facts: IDatasetSourceFacts): RecipeCockpitDatasetSourceKind {
        // THE LAST RULE MATCHES EVERY DATA SET
        return DATASET_SOURCE_RULES.find(rule => rule.isMatch(facts))?.sourceKind ?? 'treecipe';
    }

    // THE PANEL READS THE KIND AS POSTED: ONE IT DOES NOT KNOW DRAWS NO LABEL
    static findRule(sourceKind: unknown): IDatasetSourceRule | undefined {
        return DATASET_SOURCE_RULES.find(rule => rule.sourceKind === sourceKind);
    }

    static isAdapterKind(sourceKind: unknown): boolean {
        return sourceKind === 'adapter' || sourceKind === 'branchAdapter';
    }

}
