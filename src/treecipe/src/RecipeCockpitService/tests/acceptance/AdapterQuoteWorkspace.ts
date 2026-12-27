import { RecipeCockpitJourney } from './RecipeCockpitJourney';
import { ADAPTER_TAB_NAME } from './AdapterWorkspace';
import { readRecipeFieldNamesByObject, readWorkspaceFile } from './TreecipeTabWorkspace';

/*
    What #822's quick start journey loads: adapterQuoteWorkspace, an sfdx project of Account,
    Opportunity under it and Quote under Opportunity, and the faker-js run Generate Treecipe wrote over
    it (one tree, Account-thru-Quote). The org holds one Account named Acme with two Opportunities,
    Acme Renewal and Acme Expansion, and no Quote. A workspace of its own, so the #580 journeys and
    their baselines stay as they are.
*/

export const QUOTE_FIXTURE = 'adapterQuoteWorkspace';
export const QUOTE_TREE_NAME = 'Account-thru-Quote';
export const QUOTE_RUN_FOLDER_RELATIVE_PATH = 'treecipe/GeneratedRecipes/recipe-fakerjs-2026-12-01T09-00-00';
const QUOTE_RECIPE_RELATIVE_PATH = `${QUOTE_RUN_FOLDER_RELATIVE_PATH}/${QUOTE_TREE_NAME}/recipe-fakerjs--${QUOTE_TREE_NAME}-2026-12-01T09-00-00.yml`;

export const ACME_ACCOUNT_ID = '001000000000ACMAA2';
export const ACME_RENEWAL_ID = '006000000000RENAA2';
export const ACME_EXPANSION_ID = '006000000000EXPAA2';
export const quoteIdOf = (quoteNumber: number) => `0Q0${String(quoteNumber).padStart(12, '0')}AAA`;
const ACME_OPPORTUNITIES = [
    { Id: ACME_RENEWAL_ID, Name: 'Acme Renewal', AccountId: ACME_ACCOUNT_ID },
    { Id: ACME_EXPANSION_ID, Name: 'Acme Expansion', AccountId: ACME_ACCOUNT_ID }
];

function answerQuoteOrg(journey: RecipeCockpitJourney): void {

    // THE ORG HAS EVERY FIELD THE RECIPE WRITES; Name IS EACH OBJECT'S NAME FIELD, WHICH A SEARCH READS
    const fieldNamesByObject = readRecipeFieldNamesByObject(readWorkspaceFile(journey, QUOTE_RECIPE_RELATIVE_PATH));
    journey.org.describeAnswer = (_username, objectApiName) => {
        const fieldNames = fieldNamesByObject.get(objectApiName);
        return fieldNames && {
            name: objectApiName,
            createable: true,
            updateable: true,
            fields: fieldNames.map(fieldName => ({ name: fieldName, type: 'string', createable: true, updateable: true, nillable: fieldName !== 'Name', nameField: fieldName === 'Name' }))
        };
    };

    journey.org.queryAnswer = (_username, soql) => {
        if ( /\bFROM RecordType\b/.test(soql) ) {
            return { totalSize: 0, done: true, records: [] };
        }
        if ( /\bFROM Account\b/.test(soql) ) {
            return { totalSize: 1, done: true, records: [{ attributes: { type: 'Account' }, Id: ACME_ACCOUNT_ID, Name: 'Acme' }] };
        }
        if ( /\bFROM Opportunity\b/.test(soql) ) {
            const opportunities = /Name LIKE '%[^']*Renewal/.test(soql) ? ACME_OPPORTUNITIES.slice(0, 1) : ACME_OPPORTUNITIES;
            return { totalSize: opportunities.length, done: true, records: opportunities.map(opportunity => ({ attributes: { type: 'Opportunity' }, ...opportunity })) };
        }
        if ( /\bFROM Quote\b/.test(soql) ) {
            return { totalSize: 0, done: true, records: [] };
        }
        return undefined;
    };

    // THE FAKE ORG'S OWN Ids TAKE THE OBJECT'S NAME, AND "Quote" IS TOO SHORT FOR 18 CHARACTERS: THESE ARE Ids A Quote COULD HAVE
    let insertedQuoteCount = 0;
    journey.org.insertAnswer = (_username, objectApiName, records) => objectApiName === 'Quote'
        ? records.map(() => ({ success: true, id: quoteIdOf(++insertedQuoteCount), errors: [] }))
        : undefined;

}

// THE ADAPTER TAB ON THE QUOTE TREE WITH qa CHOSEN AND THE ORG SCRIPTED
export async function openAdapterQuoteJourney(): Promise<RecipeCockpitJourney> {
    const journey = new RecipeCockpitJourney();
    journey.settings.set('salesforce-data-treecipe.selectedFakerService', 'faker-js');
    await journey.open(QUOTE_FIXTURE);
    // A JOURNEY THAT FAILS PAST open IS NEVER HANDED TO ITS SUITE TO CLOSE, SO IT CLOSES ITSELF, AS open DOES
    try {
        answerQuoteOrg(journey);
        await journey.click('button', 'Choose org…');
        await journey.pickOrg('qa');
        await journey.openTab(ADAPTER_TAB_NAME);
    } catch (setupError) {
        await journey.close();
        throw setupError;
    }
    return journey;
}
