import * as fs from 'fs';
import * as path from 'path';

/*
    A synthetic Salesforce project of any size (#802), for timing the Recipe Cockpit's load. Objects
    Large0__c … LargeN__c, each with fieldsPerObject fields of six types, a Parent__c lookup to the
    object before it except at the start of every chain (so chains of chainLength objects become one
    relationship tree each), one active validation rule and one page layout requiring three fields.
    It writes metadata only: the run is made by Generate Treecipe, as a user's would be.
*/
export interface ILargeProjectSize {
    objectCount: number;
    fieldsPerObject: number;
    chainLength: number;
}

export const LARGE_PROJECT_OBJECTS_PATH = './force-app/main/default/objects';

const FIELD_BODIES: readonly string[] = [
    '    <length>255</length>\n    <type>Text</type>',
    '    <precision>18</precision>\n    <scale>2</scale>\n    <type>Number</type>',
    `    <type>Picklist</type>\n    <valueSet>\n        <restricted>true</restricted>\n        <valueSetDefinition>\n            <sorted>false</sorted>\n${
        Array.from({ length: 10 }, (_, valueIndex) => `            <value>\n                <fullName>v${valueIndex}</fullName>\n                <default>false</default>\n                <label>v${valueIndex}</label>\n            </value>`).join('\n')
    }\n        </valueSetDefinition>\n    </valueSet>`,
    '    <type>Date</type>',
    '    <defaultValue>false</defaultValue>\n    <type>Checkbox</type>',
    '    <type>Email</type>'
];

export class LargeProjectFixture {

    static objectApiName(objectIndex: number): string {
        return `Large${objectIndex}__c`;
    }

    static write(workspaceRoot: string, projectSize: ILargeProjectSize): void {

        const objectsPath = path.join(workspaceRoot, LARGE_PROJECT_OBJECTS_PATH);

        for ( let objectIndex = 0; objectIndex < projectSize.objectCount; objectIndex++ ) {

            const objectApiName = this.objectApiName(objectIndex);
            const objectPath = path.join(objectsPath, objectApiName);
            fs.mkdirSync(path.join(objectPath, 'fields'), { recursive: true });
            fs.writeFileSync(path.join(objectPath, `${objectApiName}.object-meta.xml`), `<?xml version="1.0" encoding="UTF-8"?>\n<CustomObject xmlns="http://soap.sforce.com/2006/04/metadata">\n    <label>${objectApiName}</label>\n</CustomObject>\n`);

            for ( let fieldIndex = 0; fieldIndex < projectSize.fieldsPerObject; fieldIndex++ ) {
                this.writeField(objectPath, `F${fieldIndex}__c`, FIELD_BODIES[fieldIndex % FIELD_BODIES.length]);
            }
            if ( objectIndex % projectSize.chainLength !== 0 ) {
                this.writeField(objectPath, 'Parent__c', `    <referenceTo>${this.objectApiName(objectIndex - 1)}</referenceTo>\n    <relationshipName>Children${objectIndex}</relationshipName>\n    <type>Lookup</type>`);
            }

            fs.mkdirSync(path.join(objectPath, 'validationRules'));
            fs.writeFileSync(path.join(objectPath, 'validationRules', 'F1_Not_Negative.validationRule-meta.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<ValidationRule xmlns="http://soap.sforce.com/2006/04/metadata">\n    <fullName>F1_Not_Negative</fullName>\n    <active>true</active>\n    <errorConditionFormula>F1__c &lt; 0</errorConditionFormula>\n    <errorMessage>F1 must not be negative.</errorMessage>\n</ValidationRule>\n`);

            fs.mkdirSync(path.join(objectPath, 'layouts'));
            const layoutItems = Array.from({ length: projectSize.fieldsPerObject }, (_, fieldIndex) => `            <layoutItems>\n                <behavior>${fieldIndex < 3 ? 'Required' : 'Edit'}</behavior>\n                <field>F${fieldIndex}__c</field>\n            </layoutItems>`).join('\n');
            fs.writeFileSync(path.join(objectPath, 'layouts', `${objectApiName}-${objectApiName} Layout.layout-meta.xml`), `<?xml version="1.0" encoding="UTF-8"?>\n<Layout xmlns="http://soap.sforce.com/2006/04/metadata">\n    <layoutSections>\n        <layoutColumns>\n${layoutItems}\n        </layoutColumns>\n    </layoutSections>\n</Layout>\n`);

        }

        fs.writeFileSync(path.join(workspaceRoot, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }] }, null, 4));
        fs.mkdirSync(path.join(workspaceRoot, 'treecipe'), { recursive: true });
        fs.writeFileSync(path.join(workspaceRoot, 'treecipe', 'treecipe.config.json'), JSON.stringify({ salesforceObjectsPath: LARGE_PROJECT_OBJECTS_PATH, dataFakerService: 'faker-js' }, null, 4));

    }

    private static writeField(objectPath: string, fieldApiName: string, fieldBody: string): void {
        fs.writeFileSync(path.join(objectPath, 'fields', `${fieldApiName}.field-meta.xml`), `<?xml version="1.0" encoding="UTF-8"?>\n<CustomField xmlns="http://soap.sforce.com/2006/04/metadata">\n    <fullName>${fieldApiName}</fullName>\n    <label>${fieldApiName}</label>\n${fieldBody}\n</CustomField>\n`);
    }

}
