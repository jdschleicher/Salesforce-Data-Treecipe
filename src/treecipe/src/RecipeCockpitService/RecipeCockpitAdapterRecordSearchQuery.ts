import { SalesforceApiName } from '../SalesforceApiName/SalesforceApiName';
import { RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_MAX_LENGTH } from './RecipeCockpitAdapterConstants';

/*
    What "Choose existing records" asks the org (#822): records of the object a lookup points at,
    by name or by Id, and what it reads back. No vscode and no connection: the run file sends the
    query this file builds and hands the answer back here.

    The object comes from the load the host holds and the name field from the org's own describe;
    both are held to the api-name rule before either is put in the SOQL. The typed text is the one
    thing the reader chose, so it is made one line, cut, and escaped as a SOQL string and as a LIKE
    pattern. An answer is untrusted: every Id is held to the Id pattern, every name made one line.
*/

// THE MOST RECORDS ONE SEARCH ANSWERS: A LIST TO PICK FROM, NOT AN EXPORT
export const RECIPE_COCKPIT_RECORD_SEARCH_LIMIT = 50;
// THE LONGEST NAME A RESULT KEEPS, SO A RECORD WITH A HUGE NAME CANNOT FILL THE PANEL OR A CONFIRMATION
const RECORD_NAME_MAX_LENGTH = 255;
const RECORD_ID_PATTERN = /^[A-Za-z0-9]{15}(?:[A-Za-z0-9]{3})?$/;
// CONTROL CHARACTERS, LINE AND PARAGRAPH SEPARATORS AND BIDI CONTROLS: NONE BELONGS IN ONE LINE OF TEXT
const NOT_ONE_LINE_PATTERN = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]+/g;

// ONE RECORD A SEARCH FOUND, OR ONE THE READER CHOSE: ITS Id AND THE NAME THE ORG GAVE IT
export interface IRecipeCockpitFoundRecord {
    recordId: string;
    name: string;
}

export class RecipeCockpitAdapterRecordSearchQuery {

    // THE TEXT AS SEARCHED: ONE LINE, TRIMMED, CUT TO WHAT A NAME FIELD CAN HOLD
    static normalizeSearchText(searchText: string): string {
        return searchText.replace(NOT_ONE_LINE_PATTERN, ' ').trim().slice(0, RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_MAX_LENGTH);
    }

    /*
        "SELECT Id, Name FROM Pricebook2 WHERE Name LIKE '%Standard%' ORDER BY Name LIMIT 50". Text
        that could be an Id also matches the record with that Id. No text lists the first records by
        name. An object with no name field is searched by Id only. Undefined for a name the api-name
        rule refuses.
    */
    static buildSearchQuery(objectApiName: string, nameFieldApiName: string | undefined, searchText: string): string | undefined {

        if ( !SalesforceApiName.isApiName(objectApiName) || ( nameFieldApiName !== undefined && !SalesforceApiName.isApiName(nameFieldApiName) ) ) {
            return undefined;
        }

        const normalizedText = this.normalizeSearchText(searchText);
        const isIdShaped = RECORD_ID_PATTERN.test(normalizedText) && this.hasValidIdSuffix(normalizedText);
        const conditions = [
            ...( isIdShaped ? [`Id = '${normalizedText}'`] : [] ),
            ...( nameFieldApiName !== undefined && normalizedText !== '' ? [`${nameFieldApiName} LIKE '%${this.escapeLikePattern(normalizedText)}%'`] : [] )
        ];
        // TEXT THAT IS NO Id, ON AN OBJECT WITH NO NAME TO MATCH IT AGAINST, CAN FIND NOTHING
        if ( normalizedText !== '' && conditions.length === 0 ) {
            return undefined;
        }

        const selectedFields = nameFieldApiName === undefined ? 'Id' : `Id, ${nameFieldApiName}`;
        const whereClause = conditions.length === 0 ? '' : ` WHERE ${conditions.join(' OR ')}`;
        return `SELECT ${selectedFields} FROM ${objectApiName}${whereClause} ORDER BY ${nameFieldApiName ?? 'Id'} LIMIT ${RECIPE_COCKPIT_RECORD_SEARCH_LIMIT}`;

    }

    /*
        An 18-character Id ends in three characters that spell where its first 15 have capitals, and
        the org refuses a whole query whose Id is not one: a name of 18 letters and digits that is
        no Id is searched by name alone. A 15-character text has no suffix to check.
    */
    static hasValidIdSuffix(idText: string): boolean {
        if ( idText.length !== 18 ) {
            return true;
        }
        const suffixAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345';
        const expectedSuffix = [0, 5, 10].map(chunkStart => {
            let capitalBits = 0;
            for ( let charIndex = 0; charIndex < 5; charIndex++ ) {
                const idCharacter = idText[chunkStart + charIndex];
                if ( idCharacter >= 'A' && idCharacter <= 'Z' ) {
                    capitalBits |= 1 << charIndex;
                }
            }
            return suffixAlphabet[capitalBits];
        }).join('');
        return idText.slice(15).toUpperCase() === expectedSuffix;
    }

    // A SOQL STRING HOLDS \ AND ' ESCAPED; IN A LIKE PATTERN % AND _ ARE WILDCARDS, SO THE READER'S OWN ARE ESCAPED TOO
    static escapeLikePattern(text: string): string {
        return text.replace(/[\\'%_]/g, character => `\\${character}`);
    }

    // EACH RECORD OF THE ANSWER WITH AN Id; ONE WITH NO NAME IS NAMED BY ITS Id. AT MOST THE SEARCH'S LIMIT, EACH Id ONCE
    static readSearchAnswer(queryAnswer: unknown, nameFieldApiName: string | undefined): IRecipeCockpitFoundRecord[] {

        const answerRecords = queryAnswer && typeof queryAnswer === 'object' ? ( queryAnswer as Record<string, unknown> ).records : undefined;
        if ( !Array.isArray(answerRecords) ) {
            return [];
        }

        const foundRecords: IRecipeCockpitFoundRecord[] = [];
        for ( const answerRecord of answerRecords.slice(0, RECIPE_COCKPIT_RECORD_SEARCH_LIMIT) ) {
            const recordFields = answerRecord && typeof answerRecord === 'object' ? answerRecord as Record<string, unknown> : {};
            const recordId = recordFields.Id;
            if ( typeof recordId !== 'string' || !RECORD_ID_PATTERN.test(recordId) || foundRecords.some(foundRecord => foundRecord.recordId === recordId) ) {
                continue;
            }
            const nameValue = nameFieldApiName === undefined ? undefined : recordFields[nameFieldApiName];
            const oneLineName = typeof nameValue === 'string' ? nameValue.replace(NOT_ONE_LINE_PATTERN, ' ').trim().slice(0, RECORD_NAME_MAX_LENGTH) : '';
            foundRecords.push({ recordId: recordId, name: oneLineName === '' ? recordId : oneLineName });
        }
        return foundRecords;

    }

    // THE INDEXES THE PANEL TICKED, EACH A RECORD OF THE LAST SEARCH, ONCE; UNDEFINED FOR ANYTHING ELSE, SO THE ROUTER REFUSES IT WHOLE
    static readPickedIndexes(candidateIndexes: unknown, foundRecordCount: number): number[] | undefined {
        if ( !Array.isArray(candidateIndexes) ) {
            return undefined;
        }
        const pickedIndexes: number[] = [];
        for ( const candidateIndex of candidateIndexes ) {
            if ( typeof candidateIndex !== 'number' || !Number.isInteger(candidateIndex) || candidateIndex < 0 || candidateIndex >= foundRecordCount || pickedIndexes.includes(candidateIndex) ) {
                return undefined;
            }
            pickedIndexes.push(candidateIndex);
        }
        return pickedIndexes;
    }

}
