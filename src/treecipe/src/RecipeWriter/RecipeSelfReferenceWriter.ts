import {
    API_NAME_PATTERN,
    FRIENDS_INDENT_STEP,
    IRecipeLines,
    IRecipeWriterRefusal,
    IScannedObject,
    RecipeCockpitRecipeWriter,
    RecipeWriterRefusalReason
} from './RecipeCockpitRecipeWriter';

/*
    "Set up self-reference" (#733): a second iteration of an object, nicknamed
    <Object>_child_NickName, whose self-lookups name the object's records, with copies of the
    friends the person chose wired to it. Generate Treecipe no longer writes one (#188 did), so this
    is the only way one reaches a recipe. A copy written before #733 reads the same way and is
    edited and removed by the same operations.

    faker-js ('nested') writes the copy as the LAST friend of the object's occurrence and its
    friends under its own friends: block; FakerJSRecipeProcessor resolves each nickname to the
    record it is generated under. snowfakery ('flat') writes each block at the top level, the copy
    right after the object's block and each friend's copy right after the block it was copied
    from, wired by bare nickname as wireLookups writes it, which the insert resolves to the first
    record holding that nickname.

    Every write is a line patch -- every line it does not add or remove keeps its bytes and its
    ending -- and is read back through the same locate rule before it is returned. Remove takes out
    exactly the lines setup added, so set up then remove gives the file back byte for byte.
*/

export type RecipeSelfReferenceLayout = 'nested' | 'flat';

// THE OBJECT OCCURRENCE A SELF-REFERENCE HANGS FROM, AND THE SELF-LOOKUP FIELDS ITS METADATA HOLDS
export interface ISelfReferenceTarget {
    layout: RecipeSelfReferenceLayout;
    objectApiName: string;
    objectNickname: string;
    selfLookupFieldApiNames: readonly string[];
}

/*
    A friend the copy should carry: the occurrence it is copied from, by nickname, and the fields of
    that occurrence that look up to the object. A field whose one-line value is already the
    object's nickname is pointed at the copy too, listed or not.
*/
export interface ISelfReferenceFriendChoice {
    objectApiName: string;
    nickname: string;
    lookupFieldApiNames: readonly string[];
}

export interface ISelfReferenceRequest extends ISelfReferenceTarget {
    friends: readonly ISelfReferenceFriendChoice[];
}

export interface ISelfReferenceCopyFriend {
    objectApiName: string;
    nickname: string;
    // THE OCCURRENCE IT WAS COPIED FROM, TOLD BY NICKNAME; undefined WHEN NO ONE OCCURRENCE MATCHES
    sourceNickname?: string;
}

/*
    An occurrence the copy could carry as a friend, and what decides whether setup takes it: a
    friend is copied only when one of its one-line fields is named as a lookup to the object or
    already holds the object's nickname.
*/
export interface ISelfReferenceFriendSource {
    objectApiName: string;
    nickname: string;
    oneLineFieldApiNames: string[];
    fieldApiNamesHoldingObjectNickname: string[];
}

export interface ISelfReferenceReading {
    copyNickname?: string;
    friends: ISelfReferenceCopyFriend[];
    friendSources: ISelfReferenceFriendSource[];
}

export type RecipeSelfReferenceReadResult =
    | { isRead: true; selfReference: ISelfReferenceReading }
    | { isRead: false; refusal: IRecipeWriterRefusal };

export type RecipeSelfReferenceWriteResult =
    | { isApplied: true; recipeText: string; copyNickname: string; addedFriendNicknames: string[]; removedFriendNicknames: string[] }
    | { isApplied: false; refusal: IRecipeWriterRefusal };

/*
    A recipe split and scanned once. A card reads the self-reference of every object that has a
    self-lookup, and a split and scan per object took 135 ms each at 11,000 objects.
*/
export interface IScannedSelfReferenceRecipe {
    recipeLines: IRecipeLines;
    scannedObjects: IScannedObject[];
}

// A SCANNED OBJECT'S ONE-LINE FIELDS, IN ORDER AND BY THE VALUE THEY HOLD
interface IOneLineFields {
    fieldApiNames: string[];
    fieldApiNamesByValue: Map<string, string[]>;
}

interface ILocatedSelfReference {
    recipeLines: IRecipeLines;
    scannedObjects: IScannedObject[];
    topOccurrence: IScannedObject;
    copy?: IScannedObject;
    copyFriends: { scannedObject: IScannedObject; sourceNickname?: string }[];
    friendSources: IScannedObject[];
}

interface ISelfReferenceWriteExpectation {
    expectedObjectCount: number;
    copyNickname: string;
    chosenSourceNicknames: string[];
    addedFriendNicknames: string[];
    removedFriendNicknames: string[];
}

interface IOutsideReference {
    scannedObject: IScannedObject;
    fieldApiName: string;
    nickname: string;
}

// ONE FRIEND'S COPY, READY TO WRITE, AND THE BLOCK IT WAS COPIED FROM
interface IFriendBlock {
    source: IScannedObject;
    nickname: string;
    lines: string[];
}

interface ILineSplice {
    startIndex: number;
    endIndex: number;
    newLines: string[];
}

const SELF_REFERENCE_COUNT = 1;
// THE TWO HEADINGS SETUP WRITES ABOVE A BLOCK, FOR THE COPY AND FOR EACH FRIEND
const SELF_REFERENCE_HEADING_PATTERN = /^# [A-Za-z][A-Za-z0-9_]* \((Child iteration of the |Added by the Recipe Cockpit under )/;
const LINE_BREAK_INSIDE_LINE_PATTERN = /[\r\u0085\u2028\u2029]/;

// READ ONCE PER SCANNED OBJECT: EVERY TARGET OF ONE SCAN ASKS EVERY OTHER BLOCK WHICH FIELDS HOLD ITS NICKNAME
const ONE_LINE_FIELDS_BY_SCANNED_OBJECT = new WeakMap<IScannedObject, IOneLineFields>();

export class RecipeSelfReferenceWriter {

    static scanRecipe(recipeText: string): IScannedSelfReferenceRecipe {
        const recipeLines = RecipeCockpitRecipeWriter.splitRecipeLines(recipeText);
        return { recipeLines: recipeLines, scannedObjects: RecipeCockpitRecipeWriter.scanRecipeObjects(recipeLines.lines) };
    }

    static readSelfReference(recipe: string | IScannedSelfReferenceRecipe, target: ISelfReferenceTarget): RecipeSelfReferenceReadResult {

        const located = this.locate(recipe, target);
        if ( 'refusal' in located ) {
            return { isRead: false, refusal: located.refusal };
        }

        return {
            isRead: true,
            selfReference: {
                ...( located.copy ? { copyNickname: located.copy.nicknames[0] } : {} ),
                friends: located.copyFriends.map(copyFriend => ({
                    objectApiName: copyFriend.scannedObject.objectApiName,
                    nickname: copyFriend.scannedObject.nicknames[0],
                    ...( copyFriend.sourceNickname !== undefined ? { sourceNickname: copyFriend.sourceNickname } : {} )
                })),
                friendSources: located.friendSources
                    .filter(friendSource => friendSource.nicknames.length === 1)
                    .map(friendSource => {
                        const oneLineFields = this.readOneLineFields(located.recipeLines.lines, friendSource);
                        return {
                            objectApiName: friendSource.objectApiName,
                            nickname: friendSource.nicknames[0],
                            oneLineFieldApiNames: oneLineFields.fieldApiNames,
                            fieldApiNamesHoldingObjectNickname: oneLineFields.fieldApiNamesByValue.get(target.objectNickname) ?? []
                        };
                    })
            }
        };

    }

    static setUpSelfReference(recipeText: string, request: ISelfReferenceRequest): RecipeSelfReferenceWriteResult {

        const located = this.locate(recipeText, request);
        if ( 'refusal' in located ) {
            return located;
        }
        const { recipeLines, scannedObjects, topOccurrence } = located;
        const topNickname = topOccurrence.nicknames[0];
        const lines = recipeLines.lines;

        if ( located.copy ) {
            return this.refuse('self-reference-already-exists', `${this.describe(request)} already has the self-reference ${located.copy.nicknames[0]}, so it was not set up again. Edit it instead.`, request);
        }

        const selfLookupFieldApiNames = this.listOneLineFieldApiNames(topOccurrence, request.selfLookupFieldApiNames);
        if ( selfLookupFieldApiNames.length === 0 ) {
            return this.refuse('self-lookup-field-not-found', `${this.describe(request)} has no one-line ${request.selfLookupFieldApiNames.join(' or ')} field to point at ${topNickname}, so no self-reference was set up.`, request);
        }

        if ( topOccurrence.friendsLineIndexes.length > 1 ) {
            return this.refuse('unsupported-self-reference-layout', `${this.describe(request)} has more than one "friends:" line, so where the self-reference goes cannot be told.`, request);
        }

        const chosenSources = this.resolveFriendChoices(located, request);
        if ( 'refusal' in chosenSources ) {
            return chosenSources;
        }

        const heldNicknames = new Set(scannedObjects.flatMap(scannedObject => scannedObject.nicknames));
        const copyNickname = this.claimNickname(`${request.objectApiName}_child_NickName`, heldNicknames);

        const copyBlock = this.buildCopiedBlockLines(lines, topOccurrence, this.shiftFor(request.layout), copyNickname, SELF_REFERENCE_COUNT,
                                                        { fieldApiNames: new Set(selfLookupFieldApiNames), value: topNickname });
        if ( !copyBlock ) {
            return this.refuseLineBreak(request, request.objectApiName);
        }
        const copyLines = copyBlock.lines;

        const friendBlocks = this.buildFriendBlocks(lines, chosenSources, request, topNickname, copyNickname, heldNicknames);
        if ( 'refusal' in friendBlocks ) {
            return friendBlocks;
        }

        const copyHeading = `# ${request.objectApiName} (Child iteration of the ${request.objectApiName} above, through ${selfLookupFieldApiNames.join(', ')})`;
        const insertedLines = request.layout === 'nested'
            ? [
                ...( topOccurrence.friendsLineIndexes.length === 0 ? [`${RecipeCockpitRecipeWriter.getObjectLayout(topOccurrence.objectIndent).propertyIndent}friends:`] : [] ),
                `${' '.repeat(topOccurrence.objectIndent + FRIENDS_INDENT_STEP)}${copyHeading}`,
                ...copyLines,
                ...( friendBlocks.length > 0 ? [`${RecipeCockpitRecipeWriter.getObjectLayout(topOccurrence.objectIndent + FRIENDS_INDENT_STEP).propertyIndent}friends:`] : [] ),
                ...friendBlocks.flatMap(friendBlock => friendBlock.lines)
            ]
            : this.buildFlatBlockLines(copyHeading, copyLines);

        const insertIndex = RecipeCockpitRecipeWriter.findLastLineIndexOfObject(lines, topOccurrence) + 1;
        const patchedText = this.applySplices(recipeLines, request.layout === 'nested'
            ? [{ startIndex: insertIndex, endIndex: insertIndex, newLines: insertedLines }]
            : this.buildFlatFriendInserts(lines, friendBlocks, insertIndex, insertedLines));

        return this.readBack(patchedText, request, {
            expectedObjectCount: scannedObjects.length + 1 + friendBlocks.length,
            copyNickname: copyNickname,
            chosenSourceNicknames: chosenSources.map(source => source.nicknames[0]),
            addedFriendNicknames: friendBlocks.map(friendBlock => friendBlock.nickname),
            removedFriendNicknames: []
        });

    }

    /*
        Changes which friends the copy carries to exactly request.friends: a friend no longer chosen
        is removed with everything nested under it, a newly chosen one is added after the copy's
        last line, and every line of the copy and of a friend kept is left as it is.
    */
    static editSelfReference(recipeText: string, request: ISelfReferenceRequest): RecipeSelfReferenceWriteResult {

        const located = this.locate(recipeText, request);
        if ( 'refusal' in located ) {
            return located;
        }
        const { recipeLines, scannedObjects, topOccurrence, copy, copyFriends } = located;
        const lines = recipeLines.lines;

        if ( !copy ) {
            return this.refuse('self-reference-not-found', `${this.describe(request)} has no self-reference to edit. Set one up instead.`, request);
        }
        const copyNickname = copy.nicknames[0];

        const unmatchedFriend = copyFriends.find(copyFriend => copyFriend.sourceNickname === undefined);
        if ( unmatchedFriend ) {
            return this.refuse('unsupported-self-reference-layout', `${unmatchedFriend.scannedObject.nicknames[0]} under ${copyNickname} was not copied from one ${unmatchedFriend.scannedObject.objectApiName} the recipe still holds, so which friend it is cannot be told. Remove the self-reference and set it up again.`, request);
        }

        const chosenSources = this.resolveFriendChoices(located, request);
        if ( 'refusal' in chosenSources ) {
            return chosenSources;
        }

        const chosenSourceNicknames = new Set(chosenSources.map(source => source.nicknames[0]));
        const currentSourceNicknames = new Set(copyFriends.map(copyFriend => copyFriend.sourceNickname));
        const removedFriends = copyFriends.filter(copyFriend => !chosenSourceNicknames.has(copyFriend.sourceNickname));
        const keptFriends = copyFriends.filter(copyFriend => chosenSourceNicknames.has(copyFriend.sourceNickname));
        const addedSources = chosenSources.filter(source => !currentSourceNicknames.has(source.nicknames[0]));

        if ( removedFriends.length === 0 && addedSources.length === 0 ) {
            return { isApplied: true, recipeText: recipeText, copyNickname: copyNickname, addedFriendNicknames: [], removedFriendNicknames: [] };
        }

        if ( request.layout === 'nested' && copy.friendsLineIndexes.length > 1 ) {
            return this.refuse('unsupported-self-reference-layout', `${copyNickname} has more than one "friends:" line, so which to change cannot be told.`, request);
        }

        const removedObjects = new Set(removedFriends.flatMap(removedFriend => this.collectNestedObjects(scannedObjects, removedFriend.scannedObject)));
        const outsideReference = this.findReferenceFromOutside(lines, scannedObjects, removedObjects);
        if ( outsideReference ) {
            return this.refuseOutsideReference(request, outsideReference);
        }

        const heldNicknames = new Set(scannedObjects.flatMap(scannedObject => scannedObject.nicknames));
        const friendBlocks = this.buildFriendBlocks(lines, addedSources, request, topOccurrence.nicknames[0], copyNickname, heldNicknames);
        if ( 'refusal' in friendBlocks ) {
            return friendBlocks;
        }

        const splices: ILineSplice[] = [];
        const isEveryFriendGone = keptFriends.length === 0 && addedSources.length === 0;

        if ( request.layout === 'nested' && isEveryFriendGone && copy.friendsLineIndexes.length === 1 ) {
            splices.push({ startIndex: copy.friendsLineIndexes[0], endIndex: RecipeCockpitRecipeWriter.findLastLineIndexOfObject(lines, copy) + 1, newLines: [] });
        } else {
            removedFriends.forEach(removedFriend => splices.push({ ...this.findBlockSpan(lines, removedFriend.scannedObject, request.layout), newLines: [] }));
        }

        const copyEndIndex = RecipeCockpitRecipeWriter.findLastLineIndexOfObject(lines, copy) + 1;

        if ( request.layout === 'flat' ) {
            splices.push(...this.buildFlatFriendInserts(lines, friendBlocks, copyEndIndex));
        } else if ( friendBlocks.length > 0 ) {
            const insertIndex = copyEndIndex;
            splices.push({
                startIndex: insertIndex,
                endIndex: insertIndex,
                newLines: [
                    ...( request.layout === 'nested' && copy.friendsLineIndexes.length === 0 ? [`${RecipeCockpitRecipeWriter.getObjectLayout(copy.objectIndent).propertyIndent}friends:`] : [] ),
                    ...friendBlocks.flatMap(friendBlock => friendBlock.lines)
                ]
            });
        }

        const patchedText = this.applySplices(recipeLines, splices);

        return this.readBack(patchedText, request, {
            expectedObjectCount: scannedObjects.length - removedObjects.size + friendBlocks.length,
            copyNickname: copyNickname,
            chosenSourceNicknames: chosenSources.map(source => source.nicknames[0]),
            addedFriendNicknames: friendBlocks.map(friendBlock => friendBlock.nickname),
            removedFriendNicknames: removedFriends.map(removedFriend => removedFriend.scannedObject.nicknames[0])
        });

    }

    static removeSelfReference(recipeText: string, target: ISelfReferenceTarget): RecipeSelfReferenceWriteResult {

        const located = this.locate(recipeText, target);
        if ( 'refusal' in located ) {
            return located;
        }
        const { recipeLines, scannedObjects, topOccurrence, copy, copyFriends } = located;
        const lines = recipeLines.lines;

        if ( !copy ) {
            return this.refuse('self-reference-not-found', `${this.describe(target)} has no self-reference to remove; the recipe no longer holds one.`, target);
        }

        const removedObjects = new Set(target.layout === 'nested'
            ? this.collectNestedObjects(scannedObjects, copy)
            : [copy, ...copyFriends.map(copyFriend => copyFriend.scannedObject)]);
        const outsideReference = this.findReferenceFromOutside(lines, scannedObjects, removedObjects);
        if ( outsideReference ) {
            return this.refuseOutsideReference(target, outsideReference);
        }

        const splices: ILineSplice[] = [];

        if ( target.layout === 'nested' ) {
            const copySpan = this.findBlockSpan(lines, copy, 'nested');
            // THE friends: LINE SETUP WROTE: DIRECTLY ABOVE THE COPY, WITH NO OTHER FRIEND UNDER IT
            const isFriendsLineTheCopysOwn = topOccurrence.friendsLineIndexes.length === 1
                                                && topOccurrence.friendsLineIndexes[0] === copySpan.startIndex - 1
                                                && !scannedObjects.some(scannedObject => scannedObject.parentHeaderIndex === topOccurrence.headerIndex && scannedObject !== copy);
            splices.push({ startIndex: isFriendsLineTheCopysOwn ? copySpan.startIndex - 1 : copySpan.startIndex, endIndex: copySpan.endIndex, newLines: [] });
        } else {
            removedObjects.forEach(scannedObject => splices.push({ ...this.findBlockSpan(lines, scannedObject, 'flat'), newLines: [] }));
        }

        const patchedText = this.applySplices(recipeLines, splices);

        const patchedLocated = this.locate(patchedText, target);
        if ( 'refusal' in patchedLocated
                || patchedLocated.copy
                || patchedLocated.scannedObjects.length !== scannedObjects.length - removedObjects.size ) {
            return this.refuse('unsupported-self-reference-layout', `The recipe without ${copy.nicknames[0]} did not read back as the same objects less the self-reference, so nothing was removed.`, target);
        }

        return {
            isApplied: true,
            recipeText: patchedText,
            copyNickname: copy.nicknames[0],
            addedFriendNicknames: [],
            removedFriendNicknames: copyFriends.map(copyFriend => copyFriend.scannedObject.nicknames[0])
        };

    }

    /*
        The object's occurrence, its self-reference copy if it has one, and the copy's friends.
        nested: the copy is a friend of the occurrence of the same object (#188's place), and its
        friends are the ones nested under it. flat: nothing tells a block's place, so each is told
        by the NAME setup gave it -- the copy is a top-level <Object>_child_NickName (or _2, ...)
        whose self-lookup is the occurrence's nickname, and a friend is a top-level occurrence named
        as a copy of another occurrence of its object with a one-line field holding the copy's
        nickname. A block the person wrote that merely points at the copy is never part of it.
    */
    private static locate(recipe: string | IScannedSelfReferenceRecipe, target: ISelfReferenceTarget): ILocatedSelfReference | { isApplied: false; refusal: IRecipeWriterRefusal } {

        const { objectApiName, objectNickname, selfLookupFieldApiNames, layout } = target;

        if ( layout !== 'nested' && layout !== 'flat' ) {
            return this.refuse('unsupported-self-reference-layout', `"${String(layout)}" is not a recipe layout.`, target);
        }
        if ( typeof objectApiName !== 'string' || !API_NAME_PATTERN.test(objectApiName) ) {
            return this.refuse('invalid-object-api-name', `"${objectApiName}" is not an object api name.`, target);
        }
        if ( typeof objectNickname !== 'string' || !API_NAME_PATTERN.test(objectNickname) ) {
            return this.refuse('invalid-object-nickname', `"${objectNickname}" is not a nickname.`, target);
        }
        if ( !Array.isArray(selfLookupFieldApiNames) || selfLookupFieldApiNames.length === 0 ) {
            return this.refuse('self-lookup-field-not-found', `${objectApiName} has no self-lookup field in its metadata, so it has no self-reference.`, target);
        }
        const invalidFieldApiName = selfLookupFieldApiNames.find(fieldApiName => typeof fieldApiName !== 'string' || !API_NAME_PATTERN.test(fieldApiName));
        if ( invalidFieldApiName !== undefined ) {
            return this.refuse('invalid-field-api-name', `"${invalidFieldApiName}" is not a field api name.`, target);
        }

        const { recipeLines, scannedObjects } = typeof recipe === 'string' ? this.scanRecipe(recipe) : recipe;
        const lines = recipeLines.lines;

        const topOccurrences = scannedObjects.filter(scannedObject => scannedObject.objectApiName === objectApiName && scannedObject.nicknames.includes(objectNickname));
        if ( topOccurrences.length === 0 ) {
            return this.refuse('object-not-found', `The recipe has no "- object: ${objectApiName}" with the nickname ${objectNickname}.`, target);
        }
        if ( topOccurrences.length > 1 || topOccurrences[0].nicknames.length !== 1 ) {
            return this.refuse('duplicate-object', `The nickname ${objectNickname} is not held by exactly one "- object: ${objectApiName}" with one "nickname:" line, so which to change cannot be told.`, target);
        }
        const [topOccurrence] = topOccurrences;

        const copies = layout === 'nested'
            ? scannedObjects.filter(scannedObject => scannedObject.parentHeaderIndex === topOccurrence.headerIndex && scannedObject.objectApiName === objectApiName)
            : scannedObjects.filter(scannedObject => scannedObject.parentHeaderIndex === undefined
                                                        && scannedObject !== topOccurrence
                                                        && scannedObject.objectApiName === objectApiName
                                                        && scannedObject.nicknames.length === 1
                                                        && this.isNumberedNickname(scannedObject.nicknames[0], `${objectApiName}_child_NickName`)
                                                        && this.hasOneLineFieldValue(lines, scannedObject, objectNickname, selfLookupFieldApiNames));
        if ( copies.length > 1 ) {
            return this.refuse('unsupported-self-reference-layout', `${this.describe(target)} has ${copies.length} self-reference copies, so which to change cannot be told.`, target);
        }
        const [copy] = copies;
        if ( copy && copy.nicknames.length !== 1 ) {
            return this.refuse('unsupported-self-reference-layout', `The self-reference under ${objectNickname} has ${copy.nicknames.length === 0 ? 'no' : 'more than one'} "nickname:" line, so its friends cannot be told apart.`, target);
        }

        const otherTopLevelObjects = scannedObjects.filter(scannedObject => scannedObject.parentHeaderIndex === undefined && scannedObject !== topOccurrence && scannedObject !== copy);
        const isNamedAsCopyOfAnother = (scannedObject: IScannedObject): boolean => scannedObject.nicknames.length === 1
            && otherTopLevelObjects.some(candidate => candidate !== scannedObject
                                                        && candidate.objectApiName === scannedObject.objectApiName
                                                        && candidate.nicknames.length === 1
                                                        && this.isCopyNicknameOf(scannedObject.nicknames[0], candidate.nicknames[0]));
        const copyFriendObjects = !copy
            ? []
            : ( layout === 'nested'
                ? scannedObjects.filter(scannedObject => scannedObject.parentHeaderIndex === copy.headerIndex)
                : otherTopLevelObjects.filter(scannedObject => this.hasOneLineFieldValue(lines, scannedObject, copy.nicknames[0]) && isNamedAsCopyOfAnother(scannedObject)) );

        const copyGroup = new Set([copy, ...copyFriendObjects]);
        const friendSources = layout === 'nested'
            ? scannedObjects.filter(scannedObject => scannedObject.parentHeaderIndex === topOccurrence.headerIndex && scannedObject.objectApiName !== objectApiName)
            : otherTopLevelObjects.filter(scannedObject => !copyGroup.has(scannedObject));

        const copyFriends = copyFriendObjects.map(copyFriendObject => {
            const sourceNicknames = copyFriendObject.nicknames.length !== 1
                ? []
                : friendSources
                    .filter(friendSource => friendSource.objectApiName === copyFriendObject.objectApiName
                                                && friendSource.nicknames.length === 1
                                                && this.isCopyNicknameOf(copyFriendObject.nicknames[0], friendSource.nicknames[0]))
                    .map(friendSource => friendSource.nicknames[0]);
            return { scannedObject: copyFriendObject, ...( sourceNicknames.length === 1 ? { sourceNickname: sourceNicknames[0] } : {} ) };
        });

        return { recipeLines, scannedObjects, topOccurrence, copy, copyFriends, friendSources };

    }

    // THE OCCURRENCES THE CHOSEN FRIENDS ARE COPIED FROM, IN THE ORDER CHOSEN, EACH ONE OCCURRENCE THE LAYOUT LETS THE COPY CARRY
    private static resolveFriendChoices(located: ILocatedSelfReference, request: ISelfReferenceRequest): IScannedObject[] | { isApplied: false; refusal: IRecipeWriterRefusal } {

        if ( !Array.isArray(request.friends) ) {
            return this.refuse('invalid-friend-object-api-name', 'The friends to copy were not a list.', request);
        }

        const chosenNicknames = new Set<string>();
        const chosenSources: IScannedObject[] = [];

        for ( const friendChoice of request.friends ) {

            if ( typeof friendChoice !== 'object' || friendChoice === null ) {
                return this.refuse('invalid-friend-object-api-name', 'A friend to copy was not an object, nickname and lookups.', request);
            }
            const { objectApiName, nickname, lookupFieldApiNames } = friendChoice;

            if ( typeof objectApiName !== 'string' || !API_NAME_PATTERN.test(objectApiName) ) {
                return this.refuse('invalid-friend-object-api-name', `"${objectApiName}" is not an object api name.`, request);
            }
            if ( typeof nickname !== 'string' || !API_NAME_PATTERN.test(nickname) ) {
                return this.refuse('invalid-object-nickname', `"${nickname}" is not a nickname.`, request, objectApiName);
            }
            if ( !Array.isArray(lookupFieldApiNames) || lookupFieldApiNames.some(fieldApiName => typeof fieldApiName !== 'string' || !API_NAME_PATTERN.test(fieldApiName)) ) {
                return this.refuse('invalid-field-api-name', `The lookups of ${objectApiName} (${nickname}) to ${request.objectApiName} are not field api names.`, request, objectApiName);
            }
            if ( chosenNicknames.has(nickname) ) {
                return this.refuse('duplicate-friend', `${nickname} was chosen more than once.`, request, objectApiName);
            }
            chosenNicknames.add(nickname);

            const matchingSources = located.friendSources.filter(friendSource => friendSource.objectApiName === objectApiName && friendSource.nicknames.includes(nickname));
            if ( matchingSources.length !== 1 || matchingSources[0].nicknames.length !== 1 ) {
                return this.refuse('friend-not-found',
                    request.layout === 'nested'
                        ? `${this.describe(request)} has no one ${objectApiName} with the nickname ${nickname} under its friends: block to copy. Reload the Recipe Cockpit to see the recipe as it is now.`
                        : `The recipe has no one top-level ${objectApiName} with the nickname ${nickname} to copy. Reload the Recipe Cockpit to see the recipe as it is now.`,
                    request, objectApiName);
            }

            chosenSources.push(matchingSources[0]);

        }

        return chosenSources;

    }

    private static buildFriendBlocks(lines: string[],
                                        sources: readonly IScannedObject[],
                                        request: ISelfReferenceRequest,
                                        topNickname: string,
                                        copyNickname: string,
                                        heldNicknames: Set<string>): IFriendBlock[] | { isApplied: false; refusal: IRecipeWriterRefusal } {

        const friendBlocks: IFriendBlock[] = [];

        for ( const source of sources ) {

            const sourceNickname = source.nicknames[0];
            const baseNickname = RecipeCockpitRecipeWriter.buildFriendCopyBaseNickname(sourceNickname);
            if ( !baseNickname ) {
                return this.refuse('unsupported-friend-layout', `The ${source.objectApiName} ${sourceNickname} has a nickname from which no nickname of letters, digits and underscores could be made for its copy.`, request, source.objectApiName);
            }

            const lookupFieldApiNames = request.friends.find(friendChoice => friendChoice.nickname === sourceNickname)?.lookupFieldApiNames ?? [];
            const friendNickname = this.claimNickname(baseNickname, heldNicknames);
            // A LOOKUP TO THE OBJECT IS NAMED BY THE CALLER OR ALREADY HOLDS THE OBJECT'S NICKNAME (A NESTED FRIEND'S WIRED ANCESTOR)
            const friendBlock = this.buildCopiedBlockLines(lines, source, this.shiftFor(request.layout), friendNickname, undefined,
                                                            { fieldApiNames: new Set(lookupFieldApiNames), matchedValue: topNickname, value: copyNickname });

            if ( !friendBlock ) {
                return this.refuseLineBreak(request, source.objectApiName);
            }
            if ( friendBlock.rewrittenFieldCount === 0 ) {
                return this.refuse('unsupported-friend-layout', `${source.objectApiName} (${sourceNickname}) has no one-line lookup to ${request.objectApiName} to point at ${copyNickname}, so it was not copied.`, request, source.objectApiName);
            }

            // THE WORDS #197 WROTE FOR A NESTED FRIEND, SO A COPY WRITTEN BEFORE #733 READS THE SAME
            const heading = request.layout === 'nested'
                ? `# ${source.objectApiName} (Added by the Recipe Cockpit under ${copyNickname}, copied from the ${source.objectApiName} under ${topNickname})`
                : `# ${source.objectApiName} (Added by the Recipe Cockpit under ${copyNickname}, copied from ${sourceNickname})`;

            friendBlocks.push({
                source: source,
                nickname: friendNickname,
                lines: request.layout === 'nested'
                    ? [`${' '.repeat(source.objectIndent + FRIENDS_INDENT_STEP)}${heading}`, ...friendBlock.lines]
                    : this.buildFlatBlockLines(heading, friendBlock.lines)
            });

        }

        return friendBlocks;

    }

    /*
        An occurrence's own block -- never its friends: block -- moved shift columns right, with its
        nickname rewritten, its count too when one is given, and every one-line field that is named
        or holds matchedValue set to the lookup value. undefined when a line holds a line break the
        JS split does not see, since such a line could not be moved exactly.
    */
    private static buildCopiedBlockLines(lines: string[],
                                            source: IScannedObject,
                                            shift: number,
                                            nickname: string,
                                            count: number | undefined,
                                            lookupRewrite: { fieldApiNames: ReadonlySet<string>; matchedValue?: string; value: string }): { lines: string[]; rewrittenFieldCount: number } | undefined {

        const copyLayout = RecipeCockpitRecipeWriter.getObjectLayout(source.objectIndent + shift);
        const rewrittenLinesByIndex = new Map<number, string>();

        source.propertyLineIndexes.nickname.forEach(lineIndex => rewrittenLinesByIndex.set(lineIndex, `${copyLayout.propertyIndent}nickname: ${nickname}`));
        if ( count !== undefined ) {
            source.propertyLineIndexes.count.forEach(lineIndex => rewrittenLinesByIndex.set(lineIndex, `${copyLayout.propertyIndent}count: ${count}`));
        }

        const rewrittenFields = source.fields
            .filter(scannedField => scannedField.endIndex === scannedField.startIndex + 1
                                        && ( lookupRewrite.fieldApiNames.has(scannedField.fieldApiName)
                                                || ( lookupRewrite.matchedValue !== undefined && this.readOneLineValue(lines, source, scannedField) === lookupRewrite.matchedValue ) ));
        rewrittenFields.forEach(scannedField => rewrittenLinesByIndex.set(scannedField.startIndex, `${copyLayout.fieldIndent}${scannedField.fieldApiName}: ${lookupRewrite.value}`));

        const indentation = ' '.repeat(shift);
        const copiedLines = RecipeCockpitRecipeWriter.collectOwnBlockLineIndexes(lines, source).map(lineIndex => (
            rewrittenLinesByIndex.get(lineIndex) ?? ( lines[lineIndex] ? `${indentation}${lines[lineIndex]}` : lines[lineIndex] )
        ));

        return copiedLines.some(copiedLine => LINE_BREAK_INSIDE_LINE_PATTERN.test(copiedLine))
            ? undefined
            : { lines: copiedLines, rewrittenFieldCount: rewrittenFields.length };

    }

    /*
        Where a flat recipe gets each friend's copy: right after the block it was copied from, so
        the block the person generated stays the first of its object and the copy reads as a later
        occurrence of it. A source written above the self-reference copy would have its copy above
        the nickname it points at, so that one goes right after the self-reference copy instead.
    */
    private static buildFlatFriendInserts(lines: string[], friendBlocks: readonly IFriendBlock[], copyEndIndex: number, copyBlockLines: string[] = []): ILineSplice[] {

        // SET UP WRITES THE SELF-REFERENCE COPY ITSELF AT copyEndIndex, AHEAD OF ANY FRIEND THAT LANDS THERE
        const insertedLinesByIndex = new Map<number, string[]>(copyBlockLines.length > 0 ? [[copyEndIndex, copyBlockLines]] : []);

        friendBlocks.forEach(friendBlock => {
            const insertIndex = Math.max(RecipeCockpitRecipeWriter.findLastLineIndexOfObject(lines, friendBlock.source) + 1, copyEndIndex);
            insertedLinesByIndex.set(insertIndex, [...( insertedLinesByIndex.get(insertIndex) ?? [] ), ...friendBlock.lines]);
        });

        return [...insertedLinesByIndex].map(([insertIndex, insertedLines]) => ({ startIndex: insertIndex, endIndex: insertIndex, newLines: insertedLines }));

    }

    // A FLAT RECIPE'S BLOCK, AS RelationshipService WRITES ONE: A BLANK LINE, ITS HEADING, A BLANK LINE, THE BLOCK
    private static buildFlatBlockLines(heading: string, blockLines: string[]): string[] {
        return ['', heading, '', ...blockLines];
    }

    /*
        The lines a block occupies with the heading setup wrote above it -- nested, the heading line
        directly above at its column; flat, a blank line, the heading and a blank line -- taken only
        when they are exactly that, so a comment the person added stays.
    */
    private static findBlockSpan(lines: string[], scannedObject: IScannedObject, layout: RecipeSelfReferenceLayout): { startIndex: number; endIndex: number } {

        const endIndex = RecipeCockpitRecipeWriter.findLastLineIndexOfObject(lines, scannedObject) + 1;
        const headerIndex = scannedObject.headerIndex;

        if ( layout === 'nested' ) {
            const headingLine = headerIndex >= 1 ? lines[headerIndex - 1] : '';
            const isSetUpHeadingAbove = headingLine.length - headingLine.trimStart().length === scannedObject.objectIndent
                                        && SELF_REFERENCE_HEADING_PATTERN.test(headingLine.trimStart());
            return { startIndex: isSetUpHeadingAbove ? headerIndex - 1 : headerIndex, endIndex: endIndex };
        }

        const isSetUpHeadingAbove = headerIndex >= 3
                                    && lines[headerIndex - 1] === ''
                                    && SELF_REFERENCE_HEADING_PATTERN.test(lines[headerIndex - 2])
                                    && lines[headerIndex - 3] === '';

        return { startIndex: isSetUpHeadingAbove ? headerIndex - 3 : headerIndex, endIndex: endIndex };

    }

    /*
        Applies non-overlapping splices from the bottom up, so each one's indexes are the original
        file's. New lines take the ending of the line they follow, as RecipeCockpitRecipeWriter's
        inserts do; a removal that reaches the end of the file gives the line before it the ending
        the removed last line had, so a file that lacked a final newline lacks it again.
    */
    private static applySplices(recipeLines: IRecipeLines, splices: ILineSplice[]): string {

        const lines = recipeLines.lines.slice();
        const lineEndings = recipeLines.lineEndings.slice();
        const defaultLineEnding = lineEndings.find(lineEnding => lineEnding) ?? '\n';

        [...splices].sort((first, second) => second.startIndex - first.startIndex || second.endIndex - first.endIndex).forEach(splice => {

            const { startIndex, endIndex, newLines } = splice;

            if ( startIndex === endIndex ) {
                const precedingLineEnding = startIndex > 0 ? lineEndings[startIndex - 1] : '';
                if ( startIndex > 0 && !precedingLineEnding ) {
                    lineEndings[startIndex - 1] = defaultLineEnding;
                }
                const newLineEndings = newLines.map((_newLine, newLineIndex) => (
                    newLineIndex === newLines.length - 1 ? precedingLineEnding : ( precedingLineEnding || defaultLineEnding )
                ));
                lines.splice(startIndex, 0, ...newLines);
                lineEndings.splice(startIndex, 0, ...newLineEndings);
                return;
            }

            if ( endIndex === lines.length && startIndex > 0 ) {
                lineEndings[startIndex - 1] = lineEndings[endIndex - 1];
            }
            lines.splice(startIndex, endIndex - startIndex);
            lineEndings.splice(startIndex, endIndex - startIndex);

        });

        return RecipeCockpitRecipeWriter.joinRecipeLines({ lines: lines, lineEndings: lineEndings });

    }

    // WHAT A WRITE CLAIMS, READ AGAIN FROM ITS OWN TEXT: THE COPY, EXACTLY THE CHOSEN FRIENDS UNDER IT, AND NO OTHER OBJECT GAINED OR LOST
    private static readBack(patchedText: string, request: ISelfReferenceRequest, expected: ISelfReferenceWriteExpectation): RecipeSelfReferenceWriteResult {

        const { expectedObjectCount, copyNickname, chosenSourceNicknames, addedFriendNicknames, removedFriendNicknames } = expected;

        const patchedLocated = this.locate(patchedText, request);
        const isReadBack = !( 'refusal' in patchedLocated )
                            && patchedLocated.copy?.nicknames[0] === copyNickname
                            && patchedLocated.scannedObjects.length === expectedObjectCount
                            && patchedLocated.copyFriends.map(copyFriend => copyFriend.sourceNickname ?? '').sort().join('\n') === [...chosenSourceNicknames].sort().join('\n')
                            && addedFriendNicknames.every(addedNickname => patchedLocated.copyFriends.some(copyFriend => copyFriend.scannedObject.nicknames[0] === addedNickname));

        if ( !isReadBack ) {
            return this.refuse('unsupported-self-reference-layout', `The recipe with ${copyNickname} did not read back as ${this.describe(request)} with that self-reference and exactly the chosen friends, so nothing was written. Its block may not end with its friends: block.`, request);
        }

        return { isApplied: true, recipeText: patchedText, copyNickname: copyNickname, addedFriendNicknames: addedFriendNicknames, removedFriendNicknames: removedFriendNicknames };

    }

    private static shiftFor(layout: RecipeSelfReferenceLayout): number {
        return layout === 'nested' ? FRIENDS_INDENT_STEP : 0;
    }

    // THE OBJECT AND EVERY OBJECT NESTED UNDER IT AT ANY DEPTH
    private static collectNestedObjects(scannedObjects: IScannedObject[], scannedObject: IScannedObject): IScannedObject[] {
        return [scannedObject, ...scannedObjects
            .filter(candidate => candidate.parentHeaderIndex === scannedObject.headerIndex)
            .flatMap(friend => this.collectNestedObjects(scannedObjects, friend))];
    }

    /*
        A one-line field of an object a write keeps that holds the nickname of one it takes out:
        removing it would leave that lookup naming no record, so the write is refused instead.
    */
    private static findReferenceFromOutside(lines: string[], scannedObjects: IScannedObject[], removedObjects: ReadonlySet<IScannedObject>): IOutsideReference | undefined {

        const removedNicknames = new Set([...removedObjects].flatMap(removedObject => removedObject.nicknames));

        for ( const scannedObject of scannedObjects.filter(candidate => !removedObjects.has(candidate)) ) {
            const referencingField = scannedObject.fields.find(scannedField => scannedField.endIndex === scannedField.startIndex + 1
                                                                                && removedNicknames.has(this.readOneLineValue(lines, scannedObject, scannedField)));
            if ( referencingField ) {
                return { scannedObject: scannedObject, fieldApiName: referencingField.fieldApiName, nickname: this.readOneLineValue(lines, scannedObject, referencingField) };
            }
        }

        return undefined;

    }

    private static refuseOutsideReference(target: ISelfReferenceTarget, outsideReference: IOutsideReference): { isApplied: false; refusal: IRecipeWriterRefusal } {
        const { scannedObject, fieldApiName, nickname } = outsideReference;
        return this.refuse('unsupported-self-reference-layout', `${scannedObject.objectApiName} (${scannedObject.nicknames.join(', ') || 'no nickname'}).${fieldApiName} points at ${nickname}, which this would take out of the recipe. Point that lookup at another record first, then try again.`, target);
    }

    // A COPY'S NICKNAME IS ITS SOURCE'S buildFriendCopyBaseNickname, WITH _2, _3, ... WHEN THAT WAS HELD
    private static isCopyNicknameOf(copyNickname: string, sourceNickname: string): boolean {
        const baseNickname = RecipeCockpitRecipeWriter.buildFriendCopyBaseNickname(sourceNickname);
        return !!baseNickname && this.isNumberedNickname(copyNickname, baseNickname);
    }

    // baseNickname ITSELF, OR baseNickname_2, _3, ... AS claimNickname NAMES IT WHEN baseNickname IS HELD
    private static isNumberedNickname(nickname: string, baseNickname: string): boolean {
        return nickname === baseNickname || ( nickname.startsWith(`${baseNickname}_`) && /^[0-9]+$/.test(nickname.slice(baseNickname.length + 1)) );
    }

    private static claimNickname(baseNickname: string, heldNicknames: Set<string>): string {
        let candidateNickname = baseNickname;
        for ( let suffix = 2; heldNicknames.has(candidateNickname); suffix++ ) {
            candidateNickname = `${baseNickname}_${suffix}`;
        }
        heldNicknames.add(candidateNickname);
        return candidateNickname;
    }

    private static listOneLineFieldApiNames(scannedObject: IScannedObject, fieldApiNames: readonly string[]): string[] {
        return fieldApiNames.filter(fieldApiName => {
            const scannedFields = scannedObject.fields.filter(scannedField => scannedField.fieldApiName === fieldApiName);
            return scannedFields.length === 1 && scannedFields[0].endIndex === scannedFields[0].startIndex + 1;
        });
    }

    private static readOneLineValue(lines: string[], scannedObject: IScannedObject, scannedField: IScannedObject['fields'][number]): string {
        const fieldIndent = RecipeCockpitRecipeWriter.getObjectLayout(scannedObject.objectIndent).fieldIndent;
        return lines[scannedField.startIndex].slice(fieldIndent.length + scannedField.fieldApiName.length + 1).trim();
    }

    // WHETHER ONE OF THE OBJECT'S ONE-LINE FIELDS -- ANY, OR ONLY THOSE NAMED -- HOLDS EXACTLY value
    private static hasOneLineFieldValue(lines: string[], scannedObject: IScannedObject, value: string, onlyFieldApiNames?: readonly string[]): boolean {
        const fieldApiNamesHoldingValue = this.readOneLineFields(lines, scannedObject).fieldApiNamesByValue.get(value) ?? [];
        return onlyFieldApiNames
            ? fieldApiNamesHoldingValue.some(fieldApiName => onlyFieldApiNames.includes(fieldApiName))
            : fieldApiNamesHoldingValue.length > 0;
    }

    private static readOneLineFields(lines: string[], scannedObject: IScannedObject): IOneLineFields {

        const knownOneLineFields = ONE_LINE_FIELDS_BY_SCANNED_OBJECT.get(scannedObject);
        if ( knownOneLineFields ) {
            return knownOneLineFields;
        }

        const oneLineFields: IOneLineFields = { fieldApiNames: [], fieldApiNamesByValue: new Map() };
        scannedObject.fields
            .filter(scannedField => scannedField.endIndex === scannedField.startIndex + 1)
            .forEach(scannedField => {
                const value = this.readOneLineValue(lines, scannedObject, scannedField);
                oneLineFields.fieldApiNames.push(scannedField.fieldApiName);
                oneLineFields.fieldApiNamesByValue.set(value, [...( oneLineFields.fieldApiNamesByValue.get(value) ?? [] ), scannedField.fieldApiName]);
            });
        ONE_LINE_FIELDS_BY_SCANNED_OBJECT.set(scannedObject, oneLineFields);

        return oneLineFields;

    }

    private static describe(target: ISelfReferenceTarget): string {
        return `${target.objectApiName} (${target.objectNickname})`;
    }

    private static refuseLineBreak(target: ISelfReferenceTarget, objectApiName: string): { isApplied: false; refusal: IRecipeWriterRefusal } {
        return this.refuse('unsupported-self-reference-layout', `The ${objectApiName} block to copy has a line break inside a line (a lone carriage return, or U+0085, U+2028 or U+2029), so it could not be copied exactly.`, target, objectApiName === target.objectApiName ? undefined : objectApiName);
    }

    private static refuse(reason: RecipeWriterRefusalReason, message: string, target: ISelfReferenceTarget, friendObjectApiName?: string): { isApplied: false; refusal: IRecipeWriterRefusal } {
        return {
            isApplied: false,
            refusal: {
                reason: reason,
                message: message,
                objectApiName: typeof target.objectApiName === 'string' ? target.objectApiName : '',
                ...( typeof target.objectNickname === 'string' ? { objectNickname: target.objectNickname } : {} ),
                ...( friendObjectApiName !== undefined ? { friendObjectApiName: friendObjectApiName } : {} )
            }
        };
    }

}
