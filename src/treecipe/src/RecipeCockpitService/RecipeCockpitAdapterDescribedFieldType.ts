/*
    A field read only from the recipe file (Opportunity.Name: a recipe line, no field file, so no
    type in the objects wrapper) as the org's describe types it (#837): the metadata <type> the
    cockpit's rows, value checks and "Faker?" list read, and its size as a row draws it
    ("Text(120)", "Currency(16,2)"). A describe type not listed here gives '', which a row and a
    typed value treat as free text. Imports nothing.
*/
export interface IAdapterDescribedFieldSize {
    fieldType: string;
    length: number;
    precision: number;
    scale: number;
}

export class RecipeCockpitAdapterDescribedFieldType {

    // THE DESCRIBE'S type, AS THE API SPELLS IT, TO THE METADATA <type> OF THE SAME FIELD
    private static readonly metadataTypeByDescribeType: Readonly<Record<string, string>> = Object.freeze(Object.assign(Object.create(null), {
        'boolean': 'Checkbox',
        'combobox': 'Text',
        'currency': 'Currency',
        'date': 'Date',
        'datetime': 'DateTime',
        'double': 'Number',
        'email': 'Email',
        'encryptedstring': 'EncryptedText',
        'int': 'Number',
        'multipicklist': 'MultiselectPicklist',
        'percent': 'Percent',
        'phone': 'Phone',
        'picklist': 'Picklist',
        'reference': 'Lookup',
        'string': 'Text',
        'textarea': 'TextArea',
        'time': 'Time',
        'url': 'Url'
    }));

    private static readonly lengthSizedTypes: readonly string[] = ['Text', 'TextArea', 'EncryptedText'];
    private static readonly precisionSizedTypes: readonly string[] = ['Number', 'Currency', 'Percent'];
    static readonly picklistTypes: readonly string[] = ['Picklist', 'MultiselectPicklist'];

    static toMetadataType(describeFieldType: string): string {

        const lowerCaseType = describeFieldType.toLowerCase();

        return Object.prototype.hasOwnProperty.call(this.metadataTypeByDescribeType, lowerCaseType) ? this.metadataTypeByDescribeType[lowerCaseType] : '';

    }

    static describeType(describedField: IAdapterDescribedFieldSize): { fieldType: string; fieldTypeWithSize: string } {

        const fieldType = this.toMetadataType(describedField.fieldType);

        if ( this.lengthSizedTypes.includes(fieldType) && describedField.length > 0 ) {
            return { fieldType: fieldType, fieldTypeWithSize: `${fieldType}(${describedField.length})` };
        }
        if ( this.precisionSizedTypes.includes(fieldType) && describedField.precision > 0 ) {
            return { fieldType: fieldType, fieldTypeWithSize: `${fieldType}(${describedField.precision},${describedField.scale})` };
        }

        return { fieldType: fieldType, fieldTypeWithSize: fieldType };

    }

}
