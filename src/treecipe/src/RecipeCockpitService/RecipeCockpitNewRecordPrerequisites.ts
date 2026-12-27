import { LookupSourceReason, NewRecordsReason } from './RecipeCockpitAdapterConstants';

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

// WHERE A LOOKUP OF THE OBJECT ASKED ABOUT GETS ITS PARENTS (#822): THE LOAD'S RECORDS, NEW RECORDS CREATED FIRST, OR RECORDS THE READER CHOSE FROM THE ORG
export const NEW_RECORD_LOOKUP_SOURCES = ['loaded', 'createNew', 'chosen'] as const;
export type NewRecordLookupSource = typeof NEW_RECORD_LOOKUP_SOURCES[number];

export interface INewRecordPrerequisiteLookup {
    fieldApiName: string;
    // ABSENT FOR A LOOKUP TO AN OBJECT THE TREE DOES NOT HOLD
    parentObjectApiName?: string;
    // THE ONE OBJECT THE ORG'S DESCRIBE SAYS IT POINTS AT, IN THE TREE OR NOT (#822): WHAT Choose existing records SEARCHES
    referenceToObjectApiName?: string;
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
    // ITS PARENTS ARE RECORDS THE READER CHOSE FROM THE ORG (#822), NOT LOADED OR NEW ONES
    isChosen?: true;
    // HOW MANY THE READER CHOSE: WHAT A COUNT PER PARENT UNDER IT MULTIPLIES (#838)
    chosenRecordCount?: number;
}

// ONE LOOKUP OF THE OBJECT ASKED ABOUT AND THE SOURCES ITS PARENTS CAN COME FROM (#822): A ROW OF THE Parents PICKER
export interface INewRecordLookupOffer {
    fieldApiName: string;
    parentObjectApiName: string;
    isRequired: boolean;
    // THE LOOKUP CHOSEN IN Under, WHICH THE COUNT IS PER RECORD OF
    isUnder: boolean;
    sources: NewRecordLookupSource[];
    // THE SOURCE IN USE; ABSENT FOR AN OPTIONAL LOOKUP LEFT EMPTY
    source?: NewRecordLookupSource;
}

// ONE OBJECT TO CREATE RECORDS OF FIRST, AND THE LOOKUPS THOSE RECORDS ARE GIVEN
export interface INewRecordPrerequisiteStep {
    objectApiName: string;
    loadState: PrerequisiteLoadState;
    lookups: INewRecordPrerequisiteWiredLookup[];
    // THE LOOKUP ITS COUNT IS PER RECORD OF: THE ONE CHOSEN IN ITS Under (#838), ELSE THE ONE THE LOAD NARROWED IT BY, ELSE ITS FIRST; NONE FOR AN OBJECT THAT NEEDS NO PARENT
    primaryLookupFieldApiName?: string;
    // SET ONLY WHEN THE INPUT NAMES stepChoices (#838): A PREREQUISITE'S OWN Parents ROWS, AS THE OBJECT ASKED ABOUT HAS lookupOffers
    lookupOffers?: INewRecordLookupOffer[];
}

// WHAT THE READER CHOSE FOR ONE OBJECT TO CREATE FIRST (#838): THE LOOKUP ITS COUNT IS PER RECORD OF, AND A SOURCE PER LOOKUP
export interface INewRecordStepChoice {
    underLookupFieldApiName?: string;
    lookupSources: Readonly<Record<string, NewRecordLookupSource>>;
    // HOW MANY RECORDS THE HOST HOLDS AS CHOSEN FOR EACH LOOKUP, BY FIELD; NEVER A NUMBER A PANEL SENT THE HOST
    chosenRecordCounts?: Readonly<Record<string, number>>;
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
    // SET ONLY WHEN THE INPUT NAMES lookupSources (#822): EVERY LOOKUP OF THE OBJECT ASKED ABOUT, A SELF-LOOKUP AND ONE WITH NO OBJECT TO POINT AT LEFT OUT
    lookupOffers?: INewRecordLookupOffer[];
    // WHY THE CHAIN CANNOT BE CREATED AT ALL: THE FIRST RULE BROKEN, AND THE LOOKUP THAT BROKE IT, SO THE PANEL SAYS IT ON THAT ROW (#838)
    blocker?: { ruleName: string; reason: string; objectApiName: string; fieldApiName: string };
    /*
        SET ONLY WITH stepChoices, WHEN A RULE IS BROKEN (#838): THE OBJECTS TO CREATE FIRST THAT
        WERE REACHED, PARENTS FIRST, EACH WITH ITS lookupOffers. THE CHOICE THAT BROKE THE RULE
        CAN BE ON ONE OF THEM, AND A ROW THAT VANISHED COULD NOT BE CHANGED BACK.
    */
    blockedSteps?: INewRecordPrerequisiteStep[];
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
    /*
        THE SOURCE THE READER PICKED FOR A LOOKUP OF THE OBJECT ASKED ABOUT, BY FIELD (#822). GIVEN AT
        ALL, EVEN EMPTY, ITS OPTIONAL LOOKUPS ARE OFFERED AS lookupOffers AND NOT AS optionalLookups,
        AND ONE WITH NO SOURCE IS LEFT EMPTY. A NEEDED LOOKUP WITH NO SOURCE TAKES ITS DEFAULT.
    */
    lookupSources?: Readonly<Record<string, NewRecordLookupSource>>;
    // HOW MANY RECORDS THE READER CHOSE FOR EACH LOOKUP OF THE OBJECT ASKED ABOUT, BY FIELD
    chosenRecordCounts?: Readonly<Record<string, number>>;
    /*
        THE READER'S CHOICES FOR EACH OBJECT TO CREATE FIRST, BY OBJECT (#838). GIVEN AT ALL, EVEN
        EMPTY, WITH lookupSources, EVERY PREREQUISITE IS OFFERED ITS Under AND Parents AS THE
        OBJECT ASKED ABOUT IS: ITS OPTIONAL LOOKUPS ARE OFFERS, NOT optionalLookups.
    */
    stepChoices?: Readonly<Record<string, INewRecordStepChoice>>;
}

interface IPrerequisiteLookupCheck {
    object: INewRecordPrerequisiteObject;
    lookup: INewRecordPrerequisiteLookup;
    parentObject?: INewRecordPrerequisiteObject;
    // THE OBJECTS WHOSE NEEDS ARE BEING FOLLOWED, THE OBJECT ASKED ABOUT FIRST
    objectApiNamesAbove: readonly string[];
    loadParentObjectApiName: string;
    // THE READER'S PICK FOR A LOOKUP OF THE OBJECT ASKED ABOUT (#822); ABSENT ELSEWHERE AND WHEN THE DEFAULT HOLDS
    source?: NewRecordLookupSource;
    chosenRecordCount: number;
}

interface IPrerequisiteLookupRule {
    name: string;
    // A RULE OF A LOOKUP WHOSE PARENTS THE READER CHOSE FROM THE ORG (#822): ONLY THESE HOLD OF IT, SINCE ITS RECORDS EXIST ALREADY
    isForChosenRecords?: true;
    findReason: (lookupCheck: IPrerequisiteLookupCheck) => string | undefined;
}

const hasLoadedRecords = (object: INewRecordPrerequisiteObject | undefined) => object !== undefined && object.loadState === 'read' && object.loadedRecordCount > 0;
// A PARENT THE LOAD'S RECORDS STAND IN FOR: LOADED, AND NOT ONE THE READER ASKED TO CREATE NEW (#822)
const isUsingLoadedRecords = ({ parentObject, source }: IPrerequisiteLookupCheck) => source !== 'createNew' && hasLoadedRecords(parentObject);

/*
    What must hold of each lookup a new record needs, in order; the first rule broken is why the
    chain cannot be created. A parent with loaded records breaks none of the last three. A lookup
    whose parents the reader chose from the org (#822) is held only to the rules for chosen
    records: they exist already, so the tree, the load and the Treecipe tab do not matter.
*/
const PREREQUISITE_LOOKUP_RULES: readonly IPrerequisiteLookupRule[] = [
    {
        // A CHOSEN RECORD EXISTS IN THE ORG (#822): IT STANDS IN FOR EVERY RULE BELOW, ONCE ONE IS CHOSEN
        name: 'chosenRecordsPicked',
        isForChosenRecords: true,
        findReason: ({ object, lookup, parentObject, source, chosenRecordCount }) => source === 'chosen' && chosenRecordCount === 0
            ? LookupSourceReason.describeNoChosenRecords(object.objectApiName, lookup.fieldApiName, parentObject?.objectApiName ?? lookup.referenceToObjectApiName ?? 'parent')
            : undefined
    },
    {
        name: 'parentInTree',
        findReason: ({ object, lookup, parentObject }) => parentObject !== undefined
            ? undefined
            : `${object.objectApiName}.${lookup.fieldApiName} is a required lookup to an object that is not in this treecipe, so the Treecipe Adapter cannot create a record for it. ${lookup.referenceToObjectApiName === undefined ? 'Retrieve that object\'s metadata and generate the Treecipe again.' : `Choose existing ${lookup.referenceToObjectApiName} records for it under Parents, or retrieve that object's metadata and generate the Treecipe again.`}`
    },
    {
        // A NEW RECORD THE READER ASKED FOR IS MADE WHATEVER THE ORG HOLDS, SO A PARENT THE LOAD COULD NOT READ STOPS ONLY THE DEFAULT
        name: 'parentReadByLoad',
        findReason: ({ object, parentObject, source }) => parentObject?.loadState === 'notRead' && source !== 'createNew'
            ? NewRecordsReason.describeParentNotRead(object.objectApiName, parentObject.objectApiName)
            : undefined
    },
    {
        name: 'loadParentHasRecords',
        findReason: ({ object, parentObject, loadParentObjectApiName, source }) => parentObject?.objectApiName === loadParentObjectApiName && source !== 'createNew' && !hasLoadedRecords(parentObject)
            ? `${NewRecordsReason.describeNoParents(object.objectApiName, loadParentObjectApiName)} Change the parent's WHERE in step 1 and load again, or choose existing ${loadParentObjectApiName} records under Parents.`
            : undefined
    },
    {
        name: 'loadParentNotCreated',
        findReason: ({ object, lookup, parentObject, loadParentObjectApiName, source }) => parentObject?.objectApiName === loadParentObjectApiName && source === 'createNew'
            ? LookupSourceReason.describeLoadParentCreated(object.objectApiName, lookup.fieldApiName, loadParentObjectApiName)
            : undefined
    },
    {
        name: 'parentNotExcluded',
        findReason: (lookupCheck) => lookupCheck.parentObject?.isExcluded === true && !isUsingLoadedRecords(lookupCheck)
            ? `${lookupCheck.object.objectApiName} needs ${lookupCheck.parentObject.objectApiName} records, and ${lookupCheck.parentObject.objectApiName} is excluded on the Treecipe tab. Include it there, then load again.`
            : undefined
    },
    {
        name: 'noCycle',
        findReason: (lookupCheck) => lookupCheck.parentObject !== undefined && !isUsingLoadedRecords(lookupCheck) && lookupCheck.objectApiNamesAbove.includes(lookupCheck.parentObject.objectApiName)
            ? `${lookupCheck.object.objectApiName} and ${lookupCheck.parentObject.objectApiName} each need a record of the other first, and the last load has neither. Create one ${lookupCheck.parentObject.objectApiName} record in the org, then load again.`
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
        const treeWiredLookups: { objectApiName: string; fieldApiName: string; parentObject: INewRecordPrerequisiteObject; isCreateNew: boolean }[] = [];
        const isPickingSources = prerequisiteInput.lookupSources !== undefined;
        const isPickingSteps = isPickingSources && prerequisiteInput.stepChoices !== undefined;
        // WHAT THE READER CHOSE FOR AN OBJECT: THE OBJECT ASKED ABOUT'S OWN Parents, OR A PREREQUISITE'S STEP CHOICE (#838)
        const readChoice = (object: INewRecordPrerequisiteObject): INewRecordStepChoice | undefined => object === askedObject
            ? ( isPickingSources ? { lookupSources: prerequisiteInput.lookupSources ?? {}, ...( prerequisiteInput.chosenRecordCounts ? { chosenRecordCounts: prerequisiteInput.chosenRecordCounts } : {} ) } : undefined )
            : ( isPickingSteps ? this.readOwnValue(prerequisiteInput.stepChoices, object.objectApiName) ?? { lookupSources: {} } : undefined );
        const isPickedHere = (object: INewRecordPrerequisiteObject) => object === askedObject ? isPickingSources : isPickingSteps;
        // A PREREQUISITE'S Under IS THE READER'S WHEN IT NAMES A LOOKUP IT OFFERS, ELSE THE ONE THE LOAD NARROWED IT BY
        const findUnderLookup = (object: INewRecordPrerequisiteObject): string | undefined => {
            if ( object === askedObject ) {
                return prerequisiteInput.chosenLookupFieldApiName ?? askedObject.narrowingLookupFieldApiName;
            }
            const pickedUnder = readChoice(object)?.underLookupFieldApiName;
            return pickedUnder !== undefined && this.listLookupOffers(prerequisiteInput, object, objectsByApiName, undefined).some(lookupOffer => lookupOffer.fieldApiName === pickedUnder)
                ? pickedUnder
                : object.narrowingLookupFieldApiName;
        };
        const lookupOffersByObjectApiName = new Map<string, INewRecordLookupOffer[]>();
        const findLookupOffers = (object: INewRecordPrerequisiteObject): INewRecordLookupOffer[] => {
            if ( !isPickedHere(object) ) {
                return [];
            }
            if ( !lookupOffersByObjectApiName.has(object.objectApiName) ) {
                lookupOffersByObjectApiName.set(object.objectApiName, this.listLookupOffers(prerequisiteInput, object, objectsByApiName, findUnderLookup(object)));
            }
            return lookupOffersByObjectApiName.get(object.objectApiName) as INewRecordLookupOffer[];
        };
        // THE READER'S PICK FOR A LOOKUP, ONLY WHEN ITS OFFER HAS THAT SOURCE: ANY OTHER LEAVES THE DEFAULT
        const findPickedSource = (object: INewRecordPrerequisiteObject, fieldApiName: string): NewRecordLookupSource | undefined => {
            const pickedSource = this.readOwnValue(readChoice(object)?.lookupSources, fieldApiName);
            const lookupOffer = findLookupOffers(object).find(offer => offer.fieldApiName === fieldApiName);
            return pickedSource !== undefined && lookupOffer?.sources.includes(pickedSource) ? pickedSource : undefined;
        };
        // EACH OFFER SAYS THE SOURCE IN USE: THE ONE PICKED, ELSE THE DEFAULT A NEEDED LOOKUP TAKES
        const resolveLookupOffers = (object: INewRecordPrerequisiteObject): INewRecordLookupOffer[] => findLookupOffers(object).map(lookupOffer => {
            const source = findPickedSource(object, lookupOffer.fieldApiName) ?? this.findDefaultSource(lookupOffer);
            return source === undefined ? lookupOffer : { ...lookupOffer, source: source };
        });

        // ANSWERS THE LOOKUPS THE OBJECT'S NEW RECORDS ARE GIVEN, OR UNDEFINED ONCE A RULE IS BROKEN
        const followLookups = (object: INewRecordPrerequisiteObject): INewRecordPrerequisiteWiredLookup[] | undefined => {

            objectApiNamesAbove.push(object.objectApiName);
            const wiredLookups: INewRecordPrerequisiteWiredLookup[] = [];
            const underLookupFieldApiName = findUnderLookup(object);

            // A SELF-LOOKUP IS NEVER FOLLOWED: THE RECORD ABOVE WOULD BE ONE OF THOSE BEING MADE
            for ( const lookup of object.lookups.filter(objectLookup => objectLookup.parentObjectApiName !== object.objectApiName) ) {

                const parentObject = lookup.parentObjectApiName === undefined ? undefined : objectsByApiName.get(lookup.parentObjectApiName);
                // AN OBJECT WHOSE SOURCES ARE PICKED (#822, #838) HAS ITS OPTIONAL LOOKUPS AS OFFERS, NOT TICKS
                const isPicked = isPickedHere(object);
                const isTicked = !isPicked && tickedLookupKeys.has(this.buildLookupKey(object.objectApiName, lookup.fieldApiName));
                const source = findPickedSource(object, lookup.fieldApiName);
                const isNeeded = lookup.fieldApiName === underLookupFieldApiName || lookup.isRequired || isTicked || source !== undefined;

                if ( !isPicked && !lookup.isRequired && lookup.fieldApiName !== underLookupFieldApiName && parentObject && parentObject.loadState !== 'notRead'
                        && !parentObject.isExcluded && !hasLoadedRecords(parentObject) && parentObject.objectApiName !== prerequisiteInput.loadParentObjectApiName ) {
                    chain.optionalLookups.push({ objectApiName: object.objectApiName, fieldApiName: lookup.fieldApiName, parentObjectApiName: parentObject.objectApiName, isTicked: isTicked });
                }
                if ( !isNeeded ) {
                    continue;
                }

                const chosenRecordCount = this.readOwnValue(readChoice(object)?.chosenRecordCounts, lookup.fieldApiName) ?? 0;
                const lookupCheck: IPrerequisiteLookupCheck = {
                    object: object, lookup: lookup, parentObject: parentObject, objectApiNamesAbove: objectApiNamesAbove, loadParentObjectApiName: prerequisiteInput.loadParentObjectApiName,
                    ...( source === undefined ? {} : { source: source } ),
                    chosenRecordCount: chosenRecordCount
                };
                const isChosen = source === 'chosen';
                for ( const lookupRule of PREREQUISITE_LOOKUP_RULES.filter(candidateRule => ( candidateRule.isForChosenRecords === true ) === isChosen) ) {
                    const reason = lookupRule.findReason(lookupCheck);
                    if ( reason !== undefined ) {
                        chain.blocker = { ruleName: lookupRule.name, reason: reason, objectApiName: object.objectApiName, fieldApiName: lookup.fieldApiName };
                        return undefined;
                    }
                }

                // ONLY AN OFFERED SOURCE IS PICKED, SO A CHOSEN LOOKUP'S OFFER NAMES THE OBJECT IT POINTS AT, IN THE TREE OR NOT; NOTHING ABOVE IT IS FOLLOWED
                const chosenOffer = isChosen ? findLookupOffers(object).find(lookupOffer => lookupOffer.fieldApiName === lookup.fieldApiName) : undefined;
                if ( chosenOffer ) {
                    wiredLookups.push({ fieldApiName: lookup.fieldApiName, parentObjectApiName: chosenOffer.parentObjectApiName, isChosen: true, chosenRecordCount: chosenRecordCount });
                    continue;
                }

                // EVERY RULE PASSED, SO THE PARENT IS A TREE OBJECT
                const neededParent = parentObject as INewRecordPrerequisiteObject;
                wiredLookups.push({ fieldApiName: lookup.fieldApiName, parentObjectApiName: neededParent.objectApiName });
                treeWiredLookups.push({ objectApiName: object.objectApiName, fieldApiName: lookup.fieldApiName, parentObject: neededParent, isCreateNew: source === 'createNew' });

                if ( ( source !== 'createNew' && hasLoadedRecords(neededParent) ) || placedObjectApiNames.has(neededParent.objectApiName) ) {
                    continue;
                }

                const parentWiredLookups = followLookups(neededParent);
                if ( parentWiredLookups === undefined ) {
                    return undefined;
                }
                placedObjectApiNames.add(neededParent.objectApiName);
                chain.prerequisites.push(this.buildStep(neededParent, parentWiredLookups, findUnderLookup(neededParent), isPickingSteps ? resolveLookupOffers(neededParent) : undefined));

            }

            objectApiNamesAbove.pop();
            return wiredLookups;

        };

        const underLookupFieldApiName = findUnderLookup(askedObject);
        chain.objectLookups = followLookups(askedObject) ?? [];
        if ( !chain.blocker ) {
            const mixedSourceLookup = this.findMixedParentSource(treeWiredLookups);
            if ( mixedSourceLookup !== undefined ) {
                chain.blocker = { ruleName: 'oneSourcePerParentObject', ...mixedSourceLookup };
            }
        }
        if ( underLookupFieldApiName !== undefined && chain.objectLookups.some(objectLookup => objectLookup.fieldApiName === underLookupFieldApiName) ) {
            chain.underLookupFieldApiName = underLookupFieldApiName;
        }
        if ( chain.blocker ) {
            if ( isPickingSteps ) {
                // THE STEPS PLACED, THEN THE ONES BEING FOLLOWED WHEN THE RULE BROKE, PARENTS FIRST; THEIR LOOKUPS ARE NOT ALL WIRED, SO NONE ARE LISTED
                const reachedObjects = [...objectApiNamesAbove].reverse()
                    .flatMap(objectApiName => objectApiName === askedObject.objectApiName || placedObjectApiNames.has(objectApiName) ? [] : [objectsByApiName.get(objectApiName) as INewRecordPrerequisiteObject]);
                chain.blockedSteps = [...chain.prerequisites, ...reachedObjects.map(reachedObject => this.buildStep(reachedObject, [], findUnderLookup(reachedObject), resolveLookupOffers(reachedObject)))];
            }
            chain.prerequisites = [];
            // THE TICKED ONES STAY: A TICK CAN BE WHAT BROKE THE RULE, AND THE READER NEEDS ITS BOX TO TAKE IT BACK
            chain.optionalLookups = chain.optionalLookups.filter(optionalLookup => optionalLookup.isTicked);
        }
        if ( isPickingSources ) {
            chain.lookupOffers = resolveLookupOffers(askedObject);
        }

        return chain;

    }

    /*
        A run's records of one object are either the loaded ones or new ones, never both (#822): a
        parent with loaded records that one lookup creates new is a step of the chain, and every
        other lookup to it would then point at the new records too. So a lookup that creates new
        records of a loaded object stops the run while another lookup to it takes the loaded ones.
    */
    private static findMixedParentSource(
        treeWiredLookups: readonly { objectApiName: string; fieldApiName: string; parentObject: INewRecordPrerequisiteObject; isCreateNew: boolean }[]): { reason: string; objectApiName: string; fieldApiName: string } | undefined {
        for ( const createNewLookup of treeWiredLookups.filter(wiredLookup => wiredLookup.isCreateNew && hasLoadedRecords(wiredLookup.parentObject)) ) {
            const loadedLookup = treeWiredLookups.find(wiredLookup => !wiredLookup.isCreateNew && wiredLookup.parentObject === createNewLookup.parentObject);
            if ( loadedLookup ) {
                return {
                    reason: LookupSourceReason.describeMixedParentSources(createNewLookup.parentObject.objectApiName,
                        this.buildLookupKey(loadedLookup.objectApiName, loadedLookup.fieldApiName), this.buildLookupKey(createNewLookup.objectApiName, createNewLookup.fieldApiName)),
                    objectApiName: createNewLookup.objectApiName,
                    fieldApiName: createNewLookup.fieldApiName
                };
            }
        }
        return undefined;
    }

    private static buildStep(object: INewRecordPrerequisiteObject, wiredLookups: INewRecordPrerequisiteWiredLookup[], underLookupFieldApiName: string | undefined,
                             lookupOffers: INewRecordLookupOffer[] | undefined): INewRecordPrerequisiteStep {
        return {
            objectApiName: object.objectApiName, loadState: object.loadState, lookups: wiredLookups,
            ...this.findPrimaryLookup(wiredLookups, underLookupFieldApiName),
            ...( lookupOffers === undefined ? {} : { lookupOffers: lookupOffers } )
        };
    }

    /*
        Every lookup of an object that a source can be picked for (#822, #838), in the order
        its metadata lists them: one with an object to point at, never a self-lookup. Loaded records
        only where the load has some; Create new only for a tree object step 1 does not load by its
        WHERE and the Treecipe tab includes; Choose existing records for any.
    */
    private static listLookupOffers(prerequisiteInput: INewRecordPrerequisiteGraph, offeringObject: INewRecordPrerequisiteObject,
                                    objectsByApiName: ReadonlyMap<string, INewRecordPrerequisiteObject>, underLookupFieldApiName: string | undefined): INewRecordLookupOffer[] {

        return offeringObject.lookups.flatMap((lookup): INewRecordLookupOffer[] => {
            const parentObject = lookup.parentObjectApiName === undefined ? undefined : objectsByApiName.get(lookup.parentObjectApiName);
            const parentObjectApiName = parentObject?.objectApiName ?? lookup.referenceToObjectApiName;
            if ( parentObjectApiName === undefined || parentObjectApiName === offeringObject.objectApiName ) {
                return [];
            }
            const sources = NEW_RECORD_LOOKUP_SOURCES.filter(source => source === 'chosen'
                || ( source === 'loaded' && hasLoadedRecords(parentObject) )
                || ( source === 'createNew' && parentObject !== undefined && !parentObject.isExcluded && parentObject.objectApiName !== prerequisiteInput.loadParentObjectApiName ));
            return [{ fieldApiName: lookup.fieldApiName, parentObjectApiName: parentObjectApiName, isRequired: lookup.isRequired, isUnder: lookup.fieldApiName === underLookupFieldApiName, sources: sources }];
        });

    }

    // WHAT A NEEDED LOOKUP USES WHEN NOTHING IS PICKED, AS BEFORE #822: THE LOADED RECORDS, ELSE NEW ONES CREATED FIRST. AN OPTIONAL ONE IS LEFT EMPTY
    private static findDefaultSource(lookupOffer: INewRecordLookupOffer): NewRecordLookupSource | undefined {
        if ( !lookupOffer.isRequired && !lookupOffer.isUnder ) {
            return undefined;
        }
        return lookupOffer.sources.includes('loaded') ? 'loaded' : lookupOffer.sources.includes('createNew') ? 'createNew' : undefined;
    }

    // A PICKED VALUE BY FIELD, OWN KEYS ONLY: THE PANEL'S MAPS ARE KEYED BY FIELD NAMES FROM A WORKSPACE FILE
    private static readOwnValue<T>(valuesByFieldApiName: Readonly<Record<string, T>> | undefined, fieldApiName: string): T | undefined {
        return valuesByFieldApiName !== undefined && Object.prototype.hasOwnProperty.call(valuesByFieldApiName, fieldApiName) ? valuesByFieldApiName[fieldApiName] : undefined;
    }

    /*
        Whether Generate records runs the chain's own path (#751) rather than one lookup's: when it
        creates parents first, when a lookup's parents were chosen from the org, or when an optional
        lookup of the object asked about is filled (#822). The default fills only the Under lookup.
    */
    static isChainRun(chain: INewRecordPrerequisiteChain): boolean {
        return chain.prerequisites.length > 0
            || chain.objectLookups.some(objectLookup => objectLookup.isChosen === true)
            || ( chain.lookupOffers ?? [] ).some(lookupOffer => lookupOffer.source !== undefined && !lookupOffer.isRequired && !lookupOffer.isUnder);
    }

    // EVERY STEP CHOICE NAMES AN OBJECT OF THE CHAIN, AND ONLY AN Under AND SOURCES ITS STEP OFFERS (#838): A PANEL SENDS NOTHING ELSE, SO THE ROUTER REFUSES ANY OTHER
    static isEveryStepChoiceOffered(steps: readonly INewRecordPrerequisiteStep[], stepChoices: Readonly<Record<string, INewRecordStepChoice>>): boolean {
        return Object.entries(stepChoices).every(([objectApiName, stepChoice]) => {
            const lookupOffers = steps.find(step => step.objectApiName === objectApiName)?.lookupOffers;
            return lookupOffers !== undefined
                && ( stepChoice.underLookupFieldApiName === undefined || lookupOffers.some(lookupOffer => lookupOffer.fieldApiName === stepChoice.underLookupFieldApiName) )
                && Object.entries(stepChoice.lookupSources).every(([fieldApiName, source]) => lookupOffers.some(lookupOffer => lookupOffer.fieldApiName === fieldApiName && lookupOffer.sources.includes(source)));
        });
    }

    private static findPrimaryLookup(wiredLookups: readonly INewRecordPrerequisiteWiredLookup[], underLookupFieldApiName: string | undefined): { primaryLookupFieldApiName?: string } {
        const primaryLookup = wiredLookups.find(wiredLookup => wiredLookup.fieldApiName === underLookupFieldApiName) ?? wiredLookups[0];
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
                            countsPerParentByObjectApiName: ReadonlyMap<string, number>,
                            chosenRecordCounts?: Readonly<Record<string, number>>): INewRecordPrerequisiteStepCount[] | undefined {

        const recordCountsByObjectApiName = new Map(objects.map(object => [object.objectApiName, object.loadedRecordCount] as const));
        const stepCounts: INewRecordPrerequisiteStepCount[] = [];

        for ( const step of steps ) {

            const countPerParent = countsPerParentByObjectApiName.get(step.objectApiName);
            if ( countPerParent === undefined || !Number.isSafeInteger(countPerParent) || countPerParent < 1 ) {
                return undefined;
            }

            const primaryLookup = step.lookups.find(wiredLookup => wiredLookup.fieldApiName === step.primaryLookupFieldApiName);
            const primaryParentObjectApiName = primaryLookup?.parentObjectApiName;
            // A COUNT PER CHOSEN RECORD (#822) IS PER RECORD THE READER CHOSE, NOT PER RECORD THE LOAD READ OF THAT OBJECT
            const parentRecordCount = primaryLookup === undefined ? undefined
                : primaryLookup.isChosen ? primaryLookup.chosenRecordCount ?? this.readOwnValue(chosenRecordCounts, primaryLookup.fieldApiName) ?? 0
                : recordCountsByObjectApiName.get(primaryLookup.parentObjectApiName) ?? 0;
            const recordCount = parentRecordCount === undefined ? countPerParent : countPerParent * parentRecordCount;
            // THE RECORDS PLANNED ARE WHAT A STEP BELOW GOES UNDER; A PREREQUISITE HAD NONE LOADED, OR NONE THAT ARE USED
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

    /*
        "6 Project__c records, 3 per chosen Opportunity record under Opportunity__c": what a step's
        row totals and the confirmation lists (#838), so the two say the same. The parent is new
        when an earlier step of the run creates it, chosen when the reader picked it, else loaded.
    */
    static describeStepTotal(step: INewRecordPrerequisiteStep, stepCount: INewRecordPrerequisiteStepCount, newObjectApiNames: ReadonlySet<string>): string {
        const records = `${stepCount.recordCount} ${step.objectApiName} ${stepCount.recordCount === 1 ? 'record' : 'records'}`;
        const primaryLookup = step.lookups.find(wiredLookup => wiredLookup.fieldApiName === step.primaryLookupFieldApiName);
        if ( primaryLookup === undefined ) {
            return `${records} in all`;
        }
        const parentKind = primaryLookup.isChosen ? 'chosen' : newObjectApiNames.has(primaryLookup.parentObjectApiName) ? 'new' : 'loaded';
        return `${records}, ${stepCount.countPerParent} per ${parentKind} ${primaryLookup.parentObjectApiName} record under ${primaryLookup.fieldApiName}`;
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

    /*
        The sources a panel posted, by field (#822), read as untrusted: undefined for anything but an
        object of known sources, so the router refuses it whole. A map with no prototype, since its
        keys are field names from a workspace file.
    */
    static readLookupSources(candidateSources: unknown): Record<string, NewRecordLookupSource> | undefined {
        if ( !candidateSources || typeof candidateSources !== 'object' || Array.isArray(candidateSources) ) {
            return undefined;
        }
        const lookupSources: Record<string, NewRecordLookupSource> = Object.create(null);
        for ( const [fieldApiName, candidateSource] of Object.entries(candidateSources as Record<string, unknown>) ) {
            const source = NEW_RECORD_LOOKUP_SOURCES.find(knownSource => knownSource === candidateSource);
            if ( source === undefined ) {
                return undefined;
            }
            lookupSources[fieldApiName] = source;
        }
        return lookupSources;
    }

    /*
        The choices a panel posted for each object to create first (#838), by object, read as
        untrusted: undefined for anything but an object of { underLookupFieldApiName?, lookupSources },
        so the router refuses it whole. No chosen counts are read: the host counts what it holds.
    */
    static readStepChoices(candidateChoices: unknown): Record<string, INewRecordStepChoice> | undefined {
        if ( !candidateChoices || typeof candidateChoices !== 'object' || Array.isArray(candidateChoices) ) {
            return undefined;
        }
        const stepChoices: Record<string, INewRecordStepChoice> = Object.create(null);
        for ( const [objectApiName, candidateChoice] of Object.entries(candidateChoices as Record<string, unknown>) ) {
            const choiceRecord = candidateChoice && typeof candidateChoice === 'object' && !Array.isArray(candidateChoice) ? candidateChoice as Record<string, unknown> : undefined;
            const lookupSources = this.readLookupSources(choiceRecord?.lookupSources);
            const underLookupFieldApiName = choiceRecord?.underLookupFieldApiName;
            if ( !lookupSources || ( underLookupFieldApiName !== undefined && typeof underLookupFieldApiName !== 'string' ) ) {
                return undefined;
            }
            stepChoices[objectApiName] = { lookupSources: lookupSources, ...( typeof underLookupFieldApiName === 'string' ? { underLookupFieldApiName: underLookupFieldApiName } : {} ) };
        }
        return stepChoices;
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
                            ...( typeof lookupRecord.referenceToObjectApiName === 'string' ? { referenceToObjectApiName: lookupRecord.referenceToObjectApiName } : {} ),
                            isRequired: lookupRecord.isRequired === true
                        }]
                        : [];
                })
            }];

        });

    }

}
