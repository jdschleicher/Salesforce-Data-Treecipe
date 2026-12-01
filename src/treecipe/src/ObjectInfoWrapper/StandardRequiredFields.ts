/*
    Why a field is required (#745), as the Recipe Cockpit's field rows will show it (#747):
    - field     its own XML says so: <required>true</required>, or a MasterDetail field
    - standard  a standard field Salesforce requires on every record, which its source-format file
                does not say (Account.Name has no <required> tag)
    - layout    a page layout of the object marks it Required (#746); the Recipe Cockpit reads the
                layouts and keeps their names beside whichever source wins
    A field required more than one way is required by "field", then "standard", then "layout".

    The standard list is keyed by "<Object>.<Field>", with no prototype and an own-key check, and
    each entry carries the reason it is listed. Imports nothing, so the panel bundle can read it.
*/
export const REQUIRED_BY_SOURCES = ['field', 'standard', 'layout'] as const;
export type RequiredBy = typeof REQUIRED_BY_SOURCES[number];

export class StandardRequiredFields {

    private static readonly reasonByStandardObjectField: Readonly<Record<string, string>> = Object.freeze(Object.assign(Object.create(null), {
        'Account.Name': 'every account needs a name',
        'Asset.Name': 'every asset needs a name',
        'Campaign.Name': 'every campaign needs a name',
        'Case.Status': 'every case needs a status',
        'Contact.LastName': 'the one part of a contact name Salesforce requires',
        'Contract.AccountId': 'every contract belongs to an account',
        'Contract.Status': 'every contract needs a status',
        'Lead.Company': 'every lead needs a company',
        'Lead.LastName': 'the one part of a lead name Salesforce requires',
        'Lead.Status': 'every lead needs a status',
        'Opportunity.CloseDate': 'every opportunity needs a close date',
        'Opportunity.Name': 'every opportunity needs a name',
        'Opportunity.StageName': 'every opportunity needs a stage',
        'Pricebook2.Name': 'every price book needs a name',
        'Product2.Name': 'every product needs a name'
    }));

    static isStandardRequiredField(objectApiName: string, fieldApiName: string): boolean {

        return Object.prototype.hasOwnProperty.call(this.reasonByStandardObjectField, `${objectApiName}.${fieldApiName}`);

    }

    static listStandardRequiredObjectFields(): string[] {

        return Object.keys(this.reasonByStandardObjectField);

    }

    /*
        The objects wrapper records only "field": Account.Name and most other listed fields are
        written straight into the recipe and never become a FieldInfo. So "standard" is decided
        here, for any cockpit row, and a recorded "field" wins. undefined sets no key.
    */
    static resolveRequiredBy(recordedRequiredBy: unknown, objectApiName: string, fieldApiName: string): RequiredBy | undefined {

        if ( this.readRequiredBy(recordedRequiredBy) === 'field' ) {
            return 'field';
        }

        return this.resolveStandardRequiredBy(objectApiName, fieldApiName);

    }

    // A ROW WITH NO WRAPPER RECORD (A RECIPE-ONLY OR ITERATION-ONLY ROW) CAN BE REQUIRED ONLY BY THE STANDARD LIST
    static resolveStandardRequiredBy(objectApiName: string, fieldApiName: string): RequiredBy | undefined {

        return this.isStandardRequiredField(objectApiName, fieldApiName) ? 'standard' : undefined;

    }

    // A VALUE READ BACK FROM A WORKSPACE FILE IS ONE OF THE KNOWN SOURCES, OR undefined
    static readRequiredBy(candidate: unknown): RequiredBy | undefined {

        return REQUIRED_BY_SOURCES.find(requiredBySource => requiredBySource === candidate);

    }

}
