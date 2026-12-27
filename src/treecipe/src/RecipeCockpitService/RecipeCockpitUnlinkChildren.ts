import { RecipeCockpitObjectSelection } from './RecipeCockpitObjectSelection';
import type { IObjectSelectionRemovedLookup, IObjectSelectionTreeObject } from './RecipeCockpitObjectSelection';

/*
    Which children a chain-link unlink offers to unlink too (#824). The host plans the offer when the
    reader clicks the chain link, and plans it again when the pop-up answers, refusing a tick it did
    not offer; the panel resolves the same plan against the boxes ticked so far, so a ticked child
    shows its own children. Imports only RecipeCockpitObjectSelection, which imports nothing, so the
    panel bundles it.

    A CANDIDATE is an included object that would be left with no included parent once the unlinked
    object -- and the candidates ticked above it -- are excluded. A child that keeps another included
    parent is never offered: it stays as it is. Every offer starts unticked, so the default unlinks
    the clicked object alone (RecipeCockpitObjectSelection keeps an untouched child included).
*/

export interface IUnlinkRequiredLookup {
    fieldApiName: string;
    parentObjectApiName: string;
}

/*
    unlinkingParentObjectApiNames: the parents that must ALL be unlinked before the candidate is
    offered -- the unlinked object or candidates -- sorted by "<". requiredLookups: its required
    lookups to them, which a kept candidate warns about, since an insert fails without the parent.
*/
export interface IUnlinkCandidate {
    objectApiName: string;
    unlinkingParentObjectApiNames: string[];
    requiredLookups: IUnlinkRequiredLookup[];
}

export interface IUnlinkOfferedChild {
    objectApiName: string;
    // THE PARENT IT IS LISTED UNDER: THE UNLINKED OBJECT, OR THE TICKED CANDIDATE LAST OFFERED OF ITS UNLINKING PARENTS
    listedUnderObjectApiName: string;
    depth: number;
    isTicked: boolean;
    requiredLookups: IUnlinkRequiredLookup[];
}

export interface IUnlinkResolution {
    // IN THE ORDER THE POP-UP DRAWS THEM: EACH CHILD FOLLOWED BY THE CHILDREN LISTED UNDER IT
    offeredChildren: IUnlinkOfferedChild[];
    // THE TICKS THAT ARE OFFERED, IN offeredChildren ORDER; A TICK NOT OFFERED IS NOT HERE
    unlinkedChildObjectApiNames: string[];
}

export interface IUnlinkTree {
    treeObjects: readonly IObjectSelectionTreeObject[];
    directlyExcludedObjectApiNames: ReadonlySet<string>;
    noFieldsSelectedObjectApiNames: ReadonlySet<string>;
    removedLookups: readonly IObjectSelectionRemovedLookup[];
    // "<Object>\n<Field>" OF EVERY LOOKUP A RECORD CANNOT BE SAVED WITHOUT
    requiredLookupKeys: ReadonlySet<string>;
}

const byName = (left: string, right: string) => ( left < right ? -1 : left > right ? 1 : 0 );

export class RecipeCockpitUnlinkChildren {

    static buildLookupKey(objectApiName: string, fieldApiName: string): string {
        return `${objectApiName}\n${fieldApiName}`;
    }

    // EACH LEVEL RECOMPUTES THE CASCADE ONCE, SO A PLAN IS (TREE DEPTH x OBJECTS), NEVER (OBJECTS x OBJECTS)
    static planUnlink(unlinkTree: IUnlinkTree, unlinkedObjectApiName: string): IUnlinkCandidate[] {

        const removedLookupKeys = new Set(unlinkTree.removedLookups.map(removedLookup => this.buildLookupKey(removedLookup.objectApiName, removedLookup.fieldApiName)));
        const treeObjectApiNames = new Set(unlinkTree.treeObjects.map(treeObject => treeObject.objectApiName));
        const parentLookupsByObjectApiName = new Map<string, IUnlinkRequiredLookup[]>();
        unlinkTree.treeObjects.forEach(treeObject => {
            const parentLookups = parentLookupsByObjectApiName.get(treeObject.objectApiName) ?? [];
            treeObject.parentLookups
                .filter(lookup => lookup.parentObjectApiName !== treeObject.objectApiName
                                    && treeObjectApiNames.has(lookup.parentObjectApiName)
                                    && !removedLookupKeys.has(this.buildLookupKey(treeObject.objectApiName, lookup.fieldApiName)))
                .forEach(lookup => parentLookups.push({ fieldApiName: lookup.fieldApiName, parentObjectApiName: lookup.parentObjectApiName }));
            parentLookupsByObjectApiName.set(treeObject.objectApiName, parentLookups);
        });

        const listIncluded = (excludedObjectApiNames: Iterable<string>) => {
            const selection = RecipeCockpitObjectSelection.computeObjectSelection(unlinkTree.treeObjects, excludedObjectApiNames, unlinkTree.noFieldsSelectedObjectApiNames, unlinkTree.removedLookups);
            const excluded = new Set(selection.exclusions.map(exclusion => exclusion.objectApiName));
            return new Set([...treeObjectApiNames].filter(objectApiName => !excluded.has(objectApiName)));
        };

        if ( !listIncluded(unlinkTree.directlyExcludedObjectApiNames).has(unlinkedObjectApiName) ) {
            return [];
        }

        const unlinking = new Set([unlinkedObjectApiName]);
        const candidates: IUnlinkCandidate[] = [];

        for ( ;; ) {

            const included = listIncluded([...unlinkTree.directlyExcludedObjectApiNames, ...unlinking]);
            const nextLevel = [...parentLookupsByObjectApiName.keys()]
                .filter(objectApiName => !unlinking.has(objectApiName) && included.has(objectApiName))
                .filter(objectApiName => {
                    const parentObjectApiNames = ( parentLookupsByObjectApiName.get(objectApiName) ?? [] ).map(lookup => lookup.parentObjectApiName);
                    return parentObjectApiNames.some(parentObjectApiName => unlinking.has(parentObjectApiName))
                        && !parentObjectApiNames.some(parentObjectApiName => included.has(parentObjectApiName));
                })
                .sort(byName);

            if ( nextLevel.length === 0 ) {
                return candidates;
            }

            nextLevel.forEach(objectApiName => {
                const unlinkingParentLookups = ( parentLookupsByObjectApiName.get(objectApiName) ?? [] ).filter(lookup => unlinking.has(lookup.parentObjectApiName));
                candidates.push({
                    objectApiName: objectApiName,
                    unlinkingParentObjectApiNames: [...new Set(unlinkingParentLookups.map(lookup => lookup.parentObjectApiName))].sort(byName),
                    requiredLookups: unlinkingParentLookups.filter(lookup => unlinkTree.requiredLookupKeys.has(this.buildLookupKey(objectApiName, lookup.fieldApiName)))
                });
            });
            nextLevel.forEach(objectApiName => unlinking.add(objectApiName));

        }

    }

    /*
        A candidate is offered once every one of its unlinking parents is the unlinked object or a
        ticked, offered candidate. Ticking only adds offers, so this settles within the candidate
        count. A tick that is not offered -- its parent unticked, or a name the plan never held -- is
        dropped here, which is how the host refuses it.
    */
    static resolveOffer(candidates: readonly IUnlinkCandidate[], unlinkedObjectApiName: string, tickedObjectApiNames: ReadonlySet<string>): IUnlinkResolution {

        const unlinked = new Set<string>();
        let offered: IUnlinkCandidate[] = [];

        for ( ;; ) {
            offered = candidates.filter(candidate => candidate.unlinkingParentObjectApiNames.every(parentObjectApiName => parentObjectApiName === unlinkedObjectApiName || unlinked.has(parentObjectApiName)));
            const ticked = offered.filter(candidate => tickedObjectApiNames.has(candidate.objectApiName));
            if ( ticked.length === unlinked.size ) {
                break;
            }
            ticked.forEach(candidate => unlinked.add(candidate.objectApiName));
        }

        const offerPositionByObjectApiName = new Map(offered.map((candidate, offerPosition) => [candidate.objectApiName, offerPosition]));
        const childrenByListedUnder = new Map<string, IUnlinkCandidate[]>();
        offered.forEach(candidate => {
            const [listedUnderObjectApiName] = candidate.unlinkingParentObjectApiNames
                .filter(parentObjectApiName => parentObjectApiName !== unlinkedObjectApiName)
                .sort((left, right) => ( offerPositionByObjectApiName.get(right) as number ) - ( offerPositionByObjectApiName.get(left) as number ));
            const listedUnder = listedUnderObjectApiName ?? unlinkedObjectApiName;
            childrenByListedUnder.set(listedUnder, [...( childrenByListedUnder.get(listedUnder) ?? [] ), candidate]);
        });

        const offeredChildren: IUnlinkOfferedChild[] = [];
        const listChildren = (listedUnderObjectApiName: string, depth: number) => {
            ( childrenByListedUnder.get(listedUnderObjectApiName) ?? [] ).forEach(candidate => {
                offeredChildren.push({
                    objectApiName: candidate.objectApiName,
                    listedUnderObjectApiName: listedUnderObjectApiName,
                    depth: depth,
                    isTicked: unlinked.has(candidate.objectApiName),
                    requiredLookups: candidate.requiredLookups
                });
                listChildren(candidate.objectApiName, depth + 1);
            });
        };
        listChildren(unlinkedObjectApiName, 0);

        return {
            offeredChildren: offeredChildren,
            unlinkedChildObjectApiNames: offeredChildren.filter(offeredChild => offeredChild.isTicked).map(offeredChild => offeredChild.objectApiName)
        };

    }

    /*
        A folder stored before #824 cascaded its chain-link exclusions. Its first chain-link click
        stores what that cascade left out as direct exclusions, so the folder generates the same
        objects from then on: what the old rule auto-excluded, less what #611 and #677 cut off
        anyway, which they go on recomputing.
    */
    static materializeChainLinkCascade(unlinkTree: IUnlinkTree, directlyExcludedObjectApiNames: Iterable<string>): Set<string> {

        const directlyExcluded = [...directlyExcludedObjectApiNames];
        const cascaded = RecipeCockpitObjectSelection.computeObjectSelection(unlinkTree.treeObjects, directlyExcluded, unlinkTree.noFieldsSelectedObjectApiNames, unlinkTree.removedLookups, true);
        const cutOffWithoutChainLinks = new Set(RecipeCockpitObjectSelection.computeObjectSelection(unlinkTree.treeObjects, [], unlinkTree.noFieldsSelectedObjectApiNames, unlinkTree.removedLookups)
            .exclusions.map(exclusion => exclusion.objectApiName));

        return new Set([
            ...directlyExcluded,
            ...cascaded.exclusions
                .filter(exclusion => exclusion.kind === 'autoExcluded' && !cutOffWithoutChainLinks.has(exclusion.objectApiName))
                .map(exclusion => exclusion.objectApiName)
        ]);

    }

}
