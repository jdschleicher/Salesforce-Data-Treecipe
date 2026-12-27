import { SalesforceApiName } from '../SalesforceApiName/SalesforceApiName';
import { IScannedRecipe, RecipeCockpitRecipeWriter } from '../RecipeWriter/RecipeCockpitRecipeWriter';
import {
    IScannedSelfReferenceRecipe,
    ISelfReferenceCopyFriend,
    ISelfReferenceFriendChoice,
    ISelfReferenceTarget,
    RecipeSelfReferenceLayout,
    RecipeSelfReferenceWriter
} from '../RecipeWriter/RecipeSelfReferenceWriter';
import type {
    IRecipeCockpitObjectViewModel,
    IRecipeCockpitParentLookupViewModel,
    IRecipeCockpitSelfReferenceFriendChoiceViewModel,
    IRecipeCockpitTreeViewModel
} from './RecipeCockpitViewModel';

/*
    What "Set up self-reference" (#733) offers for one object, read from the recipe as it is and
    the run's lookups: the writer's target, the copy the recipe holds and the friends the copy could
    carry. The model is built from it and the host reads it again before a write, so the modal
    offers exactly what the write accepts. No vscode.
*/

export interface IRecipeCockpitSelfReferenceFriend extends ISelfReferenceFriendChoice {
    isOnCopy: boolean;
}

export interface IRecipeCockpitSelfReferenceRead {
    target: ISelfReferenceTarget;
    copyNickname?: string;
    friends: IRecipeCockpitSelfReferenceFriend[];
    // THE COPY'S FRIENDS AS THE RECIPE HOLDS THEM, OFFERED IN friends OR NOT: A SAVE REMOVES EACH ONE WHOSE SOURCE IS NOT CHOSEN
    copyFriends: ISelfReferenceCopyFriend[];
}

export class RecipeCockpitSelfReferenceModel {

    // faker-js NESTS A COPY UNDER friends:, snowfakery WRITES IT AS A BLOCK OF ITS OWN
    static layoutOf(fakerService: 'faker-js' | 'snowfakery'): RecipeSelfReferenceLayout {
        return fakerService === 'faker-js' ? 'nested' : 'flat';
    }

    static buildFriendKey(objectApiName: string, nickname: string): string {
        return `${objectApiName}\n${nickname}`;
    }

    // THE SAME RULE AS RelationshipService.getWritableSelfLookupFieldNames, READ FROM THE RUN'S OBJECTS WRAPPER
    static listSelfLookupFieldApiNames(objectApiName: string, parentLookups: readonly IRecipeCockpitParentLookupViewModel[]): string[] {
        return this.listLookupFieldApiNames(parentLookups, objectApiName);
    }

    // recipe: THE RECIPE'S TEXT, OR ITS ONE SCAN WHEN EVERY OBJECT OF A CARD IS READ
    static read(recipe: string | IScannedSelfReferenceRecipe,
                layout: RecipeSelfReferenceLayout,
                objectApiName: string,
                objectNickname: string,
                parentLookupsByObjectApiName: ReadonlyMap<string, readonly IRecipeCockpitParentLookupViewModel[]>): IRecipeCockpitSelfReferenceRead | { refusal: string } {

        const target: ISelfReferenceTarget = {
            layout: layout,
            objectApiName: objectApiName,
            objectNickname: objectNickname,
            selfLookupFieldApiNames: this.listSelfLookupFieldApiNames(objectApiName, parentLookupsByObjectApiName.get(objectApiName) ?? [])
        };

        if ( target.selfLookupFieldApiNames.length === 0 ) {
            return { refusal: `${objectApiName} has no lookup to itself in this run's metadata, so it has no self-reference. Run "Generate Treecipe" again if the field was added back.` };
        }

        const readResult = RecipeSelfReferenceWriter.readSelfReference(recipe, target);
        if ( 'refusal' in readResult ) {
            return { refusal: readResult.refusal.message };
        }
        const { copyNickname, friends: copyFriends, friendSources } = readResult.selfReference;

        const friends = friendSources
            .map(friendSource => ({
                friendSource: friendSource,
                lookupFieldApiNames: this.listLookupFieldApiNames(parentLookupsByObjectApiName.get(friendSource.objectApiName) ?? [], objectApiName)
            }))
            // WHAT THE WRITER COPIES: ANOTHER OBJECT, A NICKNAME A COPY'S CAN BE MADE FROM, AND A ONE-LINE LOOKUP TO POINT AT THE COPY
            .filter(({ friendSource, lookupFieldApiNames }) => friendSource.objectApiName !== objectApiName
                                                                && SalesforceApiName.isApiName(friendSource.nickname)
                                                                && !!RecipeCockpitRecipeWriter.buildFriendCopyBaseNickname(friendSource.nickname)
                                                                && ( friendSource.fieldApiNamesHoldingObjectNickname.length > 0
                                                                        || lookupFieldApiNames.some(fieldApiName => friendSource.oneLineFieldApiNames.includes(fieldApiName)) ))
            .map(({ friendSource, lookupFieldApiNames }) => ({
                objectApiName: friendSource.objectApiName,
                nickname: friendSource.nickname,
                lookupFieldApiNames: lookupFieldApiNames,
                isOnCopy: copyFriends.some(copyFriend => copyFriend.sourceNickname === friendSource.nickname && copyFriend.objectApiName === friendSource.objectApiName)
            }));

        return {
            target: target,
            ...( copyNickname !== undefined ? { copyNickname: copyNickname } : {} ),
            friends: friends,
            copyFriends: copyFriends
        };

    }

    /*
        Sets selfReference on each object of the card whose row offers the button: its top
        occurrence, told apart by one nickname, written in the card's own recipe, with a self-lookup.
        The copy and what is nested under it stay in the card's list, so their own fields, counts
        and fixed values (#467) are generated as before, but are marked so no row is drawn for them.
    */
    static attachTreeSelfReferences(tree: IRecipeCockpitTreeViewModel,
                                    objectsByApiName: ReadonlyMap<string, IRecipeCockpitObjectViewModel>,
                                    recipeFilePath: string,
                                    recipe: string | IScannedRecipe,
                                    layout: RecipeSelfReferenceLayout): void {

        const topTreeObjects = tree.objects.filter(treeObject => treeObject.iterationNickname === undefined);
        const parentLookupsByObjectApiName = new Map(topTreeObjects.map(treeObject => [treeObject.objectApiName, treeObject.parentLookups]));
        const memberKeys = new Set<string>();
        const scannedRecipe = RecipeCockpitRecipeWriter.toScannedRecipe(recipe);

        topTreeObjects.forEach(treeObject => {

            const objectViewModel = objectsByApiName.get(treeObject.objectApiName);
            const objectNickname = objectViewModel?.nickname ?? objectViewModel?.recipeNickname;

            if ( !objectViewModel
                    || objectViewModel.recipeFilePath !== recipeFilePath
                    || objectViewModel.hasIndistinctOccurrences
                    || !SalesforceApiName.isApiName(treeObject.objectApiName)
                    || !SalesforceApiName.isApiName(objectNickname) ) {
                return;
            }

            const selfReference = this.read(scannedRecipe, layout, treeObject.objectApiName, objectNickname, parentLookupsByObjectApiName);
            if ( 'refusal' in selfReference ) {
                return;
            }

            const friendChoices: IRecipeCockpitSelfReferenceFriendChoiceViewModel[] = selfReference.friends.map(friend => {
                const nestedUnderNickname = this.readParentNickname(objectsByApiName.get(friend.objectApiName), friend.nickname);
                return {
                    objectApiName: friend.objectApiName,
                    nickname: friend.nickname,
                    ...( nestedUnderNickname !== undefined && selfReference.friends.some(otherFriend => otherFriend.nickname === nestedUnderNickname) ? { nestedUnderNickname: nestedUnderNickname } : {} ),
                    ...( friend.isOnCopy ? { isOnCopy: true as const } : {} )
                };
            });

            objectViewModel.selfReference = {
                ...( selfReference.copyNickname !== undefined ? { copyNickname: selfReference.copyNickname } : {} ),
                friendChoices: friendChoices
            };

            if ( selfReference.copyNickname !== undefined ) {
                memberKeys.add(this.buildFriendKey(treeObject.objectApiName, selfReference.copyNickname));
                selfReference.copyFriends.forEach(copyFriend => memberKeys.add(this.buildFriendKey(copyFriend.objectApiName, copyFriend.nickname)));
            }

        });

        if ( memberKeys.size === 0 ) {
            return;
        }

        // WHAT IS NESTED UNDER A MEMBER GOES WITH IT; THE CARD LISTS A PARENT BEFORE WHAT IT HOLDS, SO ONE PASS REACHES EVERY LEVEL
        const memberNicknames = new Set([...memberKeys].map(memberKey => memberKey.split('\n')[1]));
        tree.objects = tree.objects.map(treeObject => {
            if ( treeObject.iterationNickname === undefined ) {
                return treeObject;
            }
            const parentNickname = this.readParentNickname(objectsByApiName.get(treeObject.objectApiName), treeObject.iterationNickname);
            const isMember = memberKeys.has(this.buildFriendKey(treeObject.objectApiName, treeObject.iterationNickname))
                                || ( layout === 'nested' && parentNickname !== undefined && memberNicknames.has(parentNickname) );
            if ( !isMember ) {
                return treeObject;
            }
            memberNicknames.add(treeObject.iterationNickname);
            return { ...treeObject, isSelfReferenceMember: true as const };
        });

    }

    // THE NICKNAME OF THE OCCURRENCE WHOSE friends: BLOCK HOLDS THE ONE NAMED
    private static readParentNickname(objectViewModel: IRecipeCockpitObjectViewModel | undefined, nickname: string): string | undefined {

        if ( !objectViewModel ) {
            return undefined;
        }

        return ( objectViewModel.nickname ?? objectViewModel.recipeNickname ) === nickname
            ? objectViewModel.parentNickname
            : objectViewModel.iterations?.find(iteration => iteration.nickname === nickname)?.parentNickname;

    }

    private static listLookupFieldApiNames(parentLookups: readonly IRecipeCockpitParentLookupViewModel[], parentObjectApiName: string): string[] {
        return parentLookups
            .filter(parentLookup => parentLookup.parentObjectApiName === parentObjectApiName && SalesforceApiName.isApiName(parentLookup.fieldApiName))
            .map(parentLookup => parentLookup.fieldApiName);
    }

}
