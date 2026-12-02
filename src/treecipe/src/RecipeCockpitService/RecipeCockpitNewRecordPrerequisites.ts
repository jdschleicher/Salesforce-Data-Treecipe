import { NewRecordsReason } from './RecipeCockpitAdapterConstants';

/*
    Which parent records an object's new records need that the last load does not have (#751), in
    the order they must be created. The Treecipe Adapter's panel and its host both ask here, so a
    reason reads the same in both. Host-free: the panel bundles it.

    A new record needs the lookup it goes under, every lookup its metadata requires (#745) and
    every optional lookup the reader ticked. A parent with loaded records satisfies a lookup. A
    parent with none is a prerequisite, and needs its own lookups the same way -- the lookup the
    load narrowed it by included, or a later load would not read the new record.
*/
export const PREREQUISITE_LOAD_STATES = ['read', 'notRead', 'notInLoad'] as const;
// read: THE LOAD QUERIED IT; notRead: ITS QUERY FAILED OR WAS SKIPPED, SO THE ORG MAY HOLD RECORDS; notInLoad: A TREE OBJECT NOT BELOW THE LOAD'S PARENT
export type PrerequisiteLoadState = typeof PREREQUISITE_LOAD_STATES[number];

export interface INewRecordPrerequisiteLookup {
    fieldApiName: string;
    // ABSENT FOR A LOOKUP TO AN OBJECT THE TREE DOES NOT HOLD
    parentObjectApiName?: string;
    isRequired: boolean;
}

// ONE OBJECT OF THE TREE AS THE LAST LOAD LEFT IT
export interface INewRecordPrerequisiteObject {
    objectApiName: string;
    loadState: PrerequisiteLoadState;
    loadedRecordCount: number;
    narrowingLookupFieldApiName?: string;
    isExcluded: boolean;
    lookups: INewRecordPrerequisiteLookup[];
}

export interface INewRecordPrerequisiteWiredLookup {
    fieldApiName: string;
    parentObjectApiName: string;
}

// ONE OBJECT TO CREATE RECORDS OF FIRST, AND THE LOOKUPS THOSE RECORDS ARE GIVEN
export interface INewRecordPrerequisiteStep {
    objectApiName: string;
    loadState: PrerequisiteLoadState;
    lookups: INewRecordPrerequisiteWiredLookup[];
    // THE LOOKUP ITS COUNT IS PER RECORD OF: THE ONE THE LOAD NARROWED IT BY, ELSE ITS FIRST; NONE FOR AN OBJECT THAT NEEDS NO PARENT
    primaryLookupFieldApiName?: string;
}

// HOW MANY RECORDS ONE OBJECT OF A CHAIN GETS: countPerParent FOR EACH RECORD ABOVE ITS PRIMARY LOOKUP, OR countPerParent IN ALL
export interface INewRecordPrerequisiteStepCount {
    objectApiName: string;
    countPerParent: number;
    primaryParentObjectApiName?: string;
    parentRecordCount?: number;
    recordCount: number;
}

// A LOOKUP THE METADATA DOES NOT REQUIRE, TO A TREE OBJECT WITH NO LOADED RECORDS: THE READER MAY TICK IT
export interface INewRecordPrerequisiteOptionalLookup {
    objectApiName: string;
    fieldApiName: string;
    parentObjectApiName: string;
    isTicked: boolean;
}

export interface INewRecordPrerequisiteChain {
    // PARENTS FIRST; NEVER THE OBJECT ITSELF
    prerequisites: INewRecordPrerequisiteStep[];
    // THE LOOKUPS THE OBJECT'S OWN NEW RECORDS ARE GIVEN
    objectLookups: INewRecordPrerequisiteWiredLookup[];
    // THE ONE OF THEM ITS RECORDS GO UNDER: THE LOOKUP CHOSEN IN Under
    underLookupFieldApiName?: string;
    optionalLookups: INewRecordPrerequisiteOptionalLookup[];
    // WHY THE CHAIN CANNOT BE CREATED AT ALL: THE FIRST RULE BROKEN
    blocker?: { ruleName: string; reason: string };
}

// THE TREE AS ONE LOAD LEFT IT: WHAT THE HOST HOLDS AND POSTS WITH THE LOADED RECORDS
export interface INewRecordPrerequisiteGraph {
    // THE OBJECT THE LOAD STARTED FROM, READ BY THE WHERE OF STEP 1
    loadParentObjectApiName: string;
    objects: readonly INewRecordPrerequisiteObject[];
}

export interface INewRecordPrerequisiteInput extends INewRecordPrerequisiteGraph {
    objectApiName: string;
    // THE LOOKUP CHOSEN IN Under; THE OBJECT'S NARROWING LOOKUP WHEN NONE IS
    chosenLookupFieldApiName?: string;
    // "<Object>.<Field>" OF EACH OPTIONAL LOOKUP TICKED
    tickedOptionalLookupKeys?: readonly string[];
}

interface IPrerequisiteLookupCheck {
    object: INewRecordPrerequisiteObject;
    lookup: INewRecordPrerequisiteLookup;
    parentObject?: INewRecordPrerequisiteObject;
    // THE OBJECTS WHOSE NEEDS ARE BEING FOLLOWED, THE OBJECT ASKED ABOUT FIRST
    objectApiNamesAbove: readonly string[];
    loadParentObjectApiName: string;
}

interface IPrerequisiteLookupRule {
    name: string;
    findReason: (lookupCheck: IPrerequisiteLookupCheck) => string | undefined;
}

const hasLoadedRecords = (object: INewRecordPrerequisiteObject | undefined) => object !== undefined && object.loadState === 'read' && object.loadedRecordCount > 0;

/*
    What must hold of each lookup a new record needs, in order; the first rule broken is why the
    chain cannot be created. A parent with loaded records breaks none of the last three.
*/
const PREREQUISITE_LOOKUP_RULES: readonly IPrerequisiteLookupRule[] = [
    {
        name: 'parentInTree',
        findReason: ({ object, lookup, parentObject }) => parentObject !== undefined
            ? undefined
            : `${object.objectApiName}.${lookup.fieldApiName} is a required lookup to an object that is not in this treecipe, so the Treecipe Adapter cannot create a record for it. Retrieve that object's metadata and generate the Treecipe again.`
    },
    {
        name: 'parentReadByLoad',
        findReason: ({ object, parentObject }) => parentObject?.loadState === 'notRead'
            ? NewRecordsReason.describeParentNotRead(object.objectApiName, parentObject.objectApiName)
            : undefined
    },
    {
        name: 'loadParentHasRecords',
        findReason: ({ object, parentObject, loadParentObjectApiName }) => parentObject?.objectApiName === loadParentObjectApiName && !hasLoadedRecords(parentObject)
            ? `${NewRecordsReason.describeNoParents(object.objectApiName, loadParentObjectApiName)} Change the parent's WHERE in step 1 and load again.`
            : undefined
    },
    {
        name: 'parentNotExcluded',
        findReason: ({ object, parentObject }) => parentObject?.isExcluded === true && !hasLoadedRecords(parentObject)
            ? `${object.objectApiName} needs ${parentObject.objectApiName} records, and ${parentObject.objectApiName} is excluded on the Treecipe tab. Include it there, then load again.`
            : undefined
    },
    {
        name: 'noCycle',
        findReason: ({ object, parentObject, objectApiNamesAbove }) => parentObject !== undefined && !hasLoadedRecords(parentObject) && objectApiNamesAbove.includes(parentObject.objectApiName)
            ? `${object.objectApiName} and ${parentObject.objectApiName} each need a record of the other first, and the last load has neither. Create one ${parentObject.objectApiName} record in the org, then load again.`
            : undefined
    }
];

const LOAD_STATE_LABELS: Record<PrerequisiteLoadState, string> = {
    read: '0 loaded',
    notRead: 'not read',
    notInLoad: 'not in this load'
};

export class RecipeCockpitNewRecordPrerequisites {

    static buildLookupKey(objectApiName: string, fieldApiName: string): string {
        return `${objectApiName}.${fieldApiName}`;
    }

    // UNDEFINED FOR AN OBJECT THE TREE DOES NOT HOLD (AN ORG-ONLY CHILD, #447): IT HAS ONE LOOKUP, TO A LOADED PARENT
    static findChain(prerequisiteInput: INewRecordPrerequisiteInput): INewRecordPrerequisiteChain | undefined {

        const objectsByApiName = new Map(prerequisiteInput.objects.map(object => [object.objectApiName, object] as const));
        const askedObject = objectsByApiName.get(prerequisiteInput.objectApiName);
        if ( !askedObject ) {
            return undefined;
        }

        const tickedLookupKeys = new Set(prerequisiteInput.tickedOptionalLookupKeys ?? []);
        const chain: INewRecordPrerequisiteChain = { prerequisites: [], objectLookups: [], optionalLookups: [] };
        const placedObjectApiNames = new Set<string>();
        const objectApiNamesAbove: string[] = [];

        // ANSWERS THE LOOKUPS THE OBJECT'S NEW RECORDS ARE GIVEN, OR UNDEFINED ONCE A RULE IS BROKEN
        const followLookups = (object: INewRecordPrerequisiteObject, underLookupFieldApiName: string | undefined): INewRecordPrerequisiteWiredLookup[] | undefined => {

            objectApiNamesAbove.push(object.objectApiName);
            const wiredLookups: INewRecordPrerequisiteWiredLookup[] = [];

            // A SELF-LOOKUP IS NEVER FOLLOWED: THE RECORD ABOVE WOULD BE ONE OF THOSE BEING MADE
            for ( const lookup of object.lookups.filter(objectLookup => objectLookup.parentObjectApiName !== object.objectApiName) ) {

                const parentObject = lookup.parentObjectApiName === undefined ? undefined : objectsByApiName.get(lookup.parentObjectApiName);
                const isTicked = tickedLookupKeys.has(this.buildLookupKey(object.objectApiName, lookup.fieldApiName));
                const isNeeded = lookup.fieldApiName === underLookupFieldApiName || lookup.isRequired || isTicked;

                if ( !lookup.isRequired && lookup.fieldApiName !== underLookupFieldApiName && parentObject && parentObject.loadState !== 'notRead'
                        && !parentObject.isExcluded && !hasLoadedRecords(parentObject) && parentObject.objectApiName !== prerequisiteInput.loadParentObjectApiName ) {
                    chain.optionalLookups.push({ objectApiName: object.objectApiName, fieldApiName: lookup.fieldApiName, parentObjectApiName: parentObject.objectApiName, isTicked: isTicked });
                }
                if ( !isNeeded ) {
                    continue;
                }

                const lookupCheck: IPrerequisiteLookupCheck = { object: object, lookup: lookup, parentObject: parentObject, objectApiNamesAbove: objectApiNamesAbove, loadParentObjectApiName: prerequisiteInput.loadParentObjectApiName };
                for ( const lookupRule of PREREQUISITE_LOOKUP_RULES ) {
                    const reason = lookupRule.findReason(lookupCheck);
                    if ( reason !== undefined ) {
                        chain.blocker = { ruleName: lookupRule.name, reason: reason };
                        return undefined;
                    }
                }

                // EVERY RULE PASSED, SO THE PARENT IS A TREE OBJECT
                const neededParent = parentObject as INewRecordPrerequisiteObject;
                wiredLookups.push({ fieldApiName: lookup.fieldApiName, parentObjectApiName: neededParent.objectApiName });

                if ( hasLoadedRecords(neededParent) || placedObjectApiNames.has(neededParent.objectApiName) ) {
                    continue;
                }

                const parentWiredLookups = followLookups(neededParent, neededParent.narrowingLookupFieldApiName);
                if ( parentWiredLookups === undefined ) {
                    return undefined;
                }
                placedObjectApiNames.add(neededParent.objectApiName);
                chain.prerequisites.push({ objectApiName: neededParent.objectApiName, loadState: neededParent.loadState, lookups: parentWiredLookups,
                    ...this.findPrimaryLookup(parentWiredLookups, neededParent.narrowingLookupFieldApiName) });

            }

            objectApiNamesAbove.pop();
            return wiredLookups;

        };

        const underLookupFieldApiName = prerequisiteInput.chosenLookupFieldApiName ?? askedObject.narrowingLookupFieldApiName;
        chain.objectLookups = followLookups(askedObject, underLookupFieldApiName) ?? [];
        if ( underLookupFieldApiName !== undefined && chain.objectLookups.some(objectLookup => objectLookup.fieldApiName === underLookupFieldApiName) ) {
            chain.underLookupFieldApiName = underLookupFieldApiName;
        }
        if ( chain.blocker ) {
            chain.prerequisites = [];
            // THE TICKED ONES STAY: A TICK CAN BE WHAT BROKE THE RULE, AND THE READER NEEDS ITS BOX TO TAKE IT BACK
            chain.optionalLookups = chain.optionalLookups.filter(optionalLookup => optionalLookup.isTicked);
        }

        return chain;

    }

    private static findPrimaryLookup(wiredLookups: readonly INewRecordPrerequisiteWiredLookup[], narrowingLookupFieldApiName: string | undefined): { primaryLookupFieldApiName?: string } {
        const primaryLookup = wiredLookups.find(wiredLookup => wiredLookup.fieldApiName === narrowingLookupFieldApiName) ?? wiredLookups[0];
        return primaryLookup ? { primaryLookupFieldApiName: primaryLookup.fieldApiName } : {};
    }

    // THE CHAIN'S OBJECTS IN THE ORDER THEIR RECORDS ARE CREATED: EACH PREREQUISITE, THEN THE OBJECT ASKED ABOUT
    static listSteps(objectApiName: string, chain: INewRecordPrerequisiteChain): INewRecordPrerequisiteStep[] {
        return [...chain.prerequisites, {
            objectApiName: objectApiName,
            loadState: 'read',
            lookups: chain.objectLookups,
            ...( chain.underLookupFieldApiName === undefined ? {} : { primaryLookupFieldApiName: chain.underLookupFieldApiName } )
        }];
    }

    /*
        How many records each step gets, parents first, so a step under a prerequisite counts the
        records planned for it. Undefined when a step has no count, or one that is not a whole
        number of one or more.
    */
    static planRecordCounts(steps: readonly INewRecordPrerequisiteStep[], objects: readonly INewRecordPrerequisiteObject[],
                            countsPerParentByObjectApiName: ReadonlyMap<string, number>): INewRecordPrerequisiteStepCount[] | undefined {

        const recordCountsByObjectApiName = new Map(objects.map(object => [object.objectApiName, object.loadedRecordCount] as const));
        const stepCounts: INewRecordPrerequisiteStepCount[] = [];

        for ( const step of steps ) {

            const countPerParent = countsPerParentByObjectApiName.get(step.objectApiName);
            if ( countPerParent === undefined || !Number.isSafeInteger(countPerParent) || countPerParent < 1 ) {
                return undefined;
            }

            const primaryParentObjectApiName = step.lookups.find(wiredLookup => wiredLookup.fieldApiName === step.primaryLookupFieldApiName)?.parentObjectApiName;
            const parentRecordCount = primaryParentObjectApiName === undefined ? undefined : recordCountsByObjectApiName.get(primaryParentObjectApiName) ?? 0;
            const recordCount = parentRecordCount === undefined ? countPerParent : countPerParent * parentRecordCount;
            // THE RECORDS PLANNED ARE WHAT A STEP BELOW GOES UNDER; A PREREQUISITE HAD NONE LOADED
            recordCountsByObjectApiName.set(step.objectApiName, recordCount);
            stepCounts.push({
                objectApiName: step.objectApiName,
                countPerParent: countPerParent,
                ...( primaryParentObjectApiName === undefined ? {} : { primaryParentObjectApiName: primaryParentObjectApiName, parentRecordCount: parentRecordCount } ),
                recordCount: recordCount
            });

        }

        return stepCounts;

    }

    // WHAT A STEP'S COUNT BOX IS A COUNT OF: "Opportunity records per Account record", OR "Claim__c records" FOR AN OBJECT THAT NEEDS NO PARENT
    static describeStepCount(step: INewRecordPrerequisiteStep): string {
        const primaryParentObjectApiName = step.lookups.find(wiredLookup => wiredLookup.fieldApiName === step.primaryLookupFieldApiName)?.parentObjectApiName;
        return primaryParentObjectApiName === undefined ? `${step.objectApiName} records` : `${step.objectApiName} records per ${primaryParentObjectApiName} record`;
    }

    // "0 loaded", "not read" OR "not in this load": THE ONE COPY THE REASON AND THE PANEL'S LIST BOTH SAY
    static describeLoadState(loadState: PrerequisiteLoadState): string {
        return LOAD_STATE_LABELS[loadState];
    }

    // "Quote needs records the last load does not have. Create them first, in this order: Claim · not in this load → Opportunity · 0 loaded."
    // NO PARENTHESES: A NOTIFICATION ESCAPES THEM
    static describeChain(objectApiName: string, prerequisites: readonly INewRecordPrerequisiteStep[]): string {
        const orderedNames = prerequisites.map(prerequisite => `${prerequisite.objectApiName} · ${LOAD_STATE_LABELS[prerequisite.loadState]}`).join(' → ');
        return `${objectApiName} needs records the last load does not have. Create them first, in this order: ${orderedNames}.`;
    }

    // WHY NO NEW RECORD OF THE OBJECT CAN BE GENERATED NOW, OR UNDEFINED: A BROKEN RULE FIRST, THEN THE PREREQUISITES STILL TO CREATE
    static findReason(prerequisiteInput: INewRecordPrerequisiteInput): string | undefined {
        const chain = this.findChain(prerequisiteInput);
        if ( chain?.blocker ) {
            return chain.blocker.reason;
        }
        return chain && chain.prerequisites.length > 0 ? this.describeChain(prerequisiteInput.objectApiName, chain.prerequisites) : undefined;
    }

    // THE GRAPH AS A PANEL READS IT FROM A MESSAGE, OR UNDEFINED FOR A MESSAGE WITHOUT ONE
    static readGraph(candidateGraph: unknown): INewRecordPrerequisiteGraph | undefined {
        const graphRecord = ( candidateGraph && typeof candidateGraph === 'object' ? candidateGraph : {} ) as Record<string, unknown>;
        return typeof graphRecord.loadParentObjectApiName === 'string'
            ? { loadParentObjectApiName: graphRecord.loadParentObjectApiName, objects: this.readObjects(graphRecord.objects) }
            : undefined;
    }

    // EVERY FIELD TYPE-CHECKED, AN ENTRY OF ANOTHER SHAPE DROPPED
    static readObjects(candidateObjects: unknown): INewRecordPrerequisiteObject[] {

        if ( !Array.isArray(candidateObjects) ) {
            return [];
        }

        return candidateObjects.flatMap((candidateObject): INewRecordPrerequisiteObject[] => {

            const objectRecord = ( candidateObject && typeof candidateObject === 'object' ? candidateObject : {} ) as Record<string, unknown>;
            const loadState = PREREQUISITE_LOAD_STATES.find(knownLoadState => knownLoadState === objectRecord.loadState);
            if ( typeof objectRecord.objectApiName !== 'string' || loadState === undefined || !Array.isArray(objectRecord.lookups) ) {
                return [];
            }

            const loadedRecordCount = Number(objectRecord.loadedRecordCount);
            return [{
                objectApiName: objectRecord.objectApiName,
                loadState: loadState,
                loadedRecordCount: Number.isInteger(loadedRecordCount) && loadedRecordCount > 0 ? loadedRecordCount : 0,
                ...( typeof objectRecord.narrowingLookupFieldApiName === 'string' ? { narrowingLookupFieldApiName: objectRecord.narrowingLookupFieldApiName } : {} ),
                isExcluded: objectRecord.isExcluded === true,
                lookups: objectRecord.lookups.flatMap((candidateLookup): INewRecordPrerequisiteLookup[] => {
                    const lookupRecord = ( candidateLookup && typeof candidateLookup === 'object' ? candidateLookup : {} ) as Record<string, unknown>;
                    return typeof lookupRecord.fieldApiName === 'string'
                        ? [{
                            fieldApiName: lookupRecord.fieldApiName,
                            ...( typeof lookupRecord.parentObjectApiName === 'string' ? { parentObjectApiName: lookupRecord.parentObjectApiName } : {} ),
                            isRequired: lookupRecord.isRequired === true
                        }]
                        : [];
                })
            }];

        });

    }

}
