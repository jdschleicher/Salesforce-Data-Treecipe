import { ObjectInfoWrapper } from '../ObjectInfoWrapper/ObjectInfoWrapper';
import { ObjectInfo } from '../ObjectInfoWrapper/ObjectInfo';
import { FieldInfo } from '../ObjectInfoWrapper/FieldInfo';
import { SalesforceApiName } from '../SalesforceApiName/SalesforceApiName';
import { PersonNameObjects } from '../ObjectInfoWrapper/PersonNameObjects';
import { StandardCompoundAddressFields } from '../ObjectInfoWrapper/StandardCompoundAddressFields';
import { CompoundComponentApiName } from '../ObjectInfoWrapper/CompoundComponentApiName';
const LOOKUP_FIELD_TYPES = ['Lookup', 'MasterDetail', 'Hierarchy'];

const TEXT_FIELD_TYPES = ['Text', 'TextArea', 'LongTextArea', 'Html', 'Email', 'Phone', 'Url'];

export type SOQLQueryKind = 'base' | 'childToParent' | 'parentToChild' | 'recordType';

export const SOQL_QUERY_KIND_LABELS: Readonly<Record<SOQLQueryKind, string>> = Object.freeze({
    base: 'Base Query',
    childToParent: 'Child-to-Parent Query',
    parentToChild: 'Parent-to-Child Query',
    recordType: 'Record Type Filtered Query'
});

// ONE RUNNABLE QUERY OF A TREE (#367): THE TEMPLATE'S "--" LINES ARE ITS NOTES, SINCE SOQL HAS NO COMMENTS
export interface ISOQLTreeQuery {
    queryKey: string;
    objectApiName: string;
    kind: SOQLQueryKind;
    notes: string[];
    text: string;
}

export class SOQLTemplateService {

    static generateSOQLTemplateMarkdownForTree(objectInfoWrapper: ObjectInfoWrapper, treeObjectNames: string[], timestamp: string): string {

        const treeWrapper = new ObjectInfoWrapper();
        for (const objectName of treeObjectNames) {
            if (objectName in objectInfoWrapper.ObjectToObjectInfoMap) {
                treeWrapper.ObjectToObjectInfoMap[objectName] = objectInfoWrapper.ObjectToObjectInfoMap[objectName];
            }
        }

        return this.generateSOQLTemplateMarkdown(treeWrapper, timestamp);

    }

    /*
        The same queries the tree's markdown holds, as data (#367): per object in name order, the
        base query, then each child-to-parent, parent-to-child and record type query in the order
        the markdown writes them. The SOSL template is not listed: it is not a query the cockpit runs.
    */
    static listTreeQueries(objectInfoWrapper: ObjectInfoWrapper, treeObjectNames: string[]): ISOQLTreeQuery[] {

        const treeQueries: ISOQLTreeQuery[] = [];
        const objectNames = [...new Set(treeObjectNames)]
            .filter(objectName => Object.prototype.hasOwnProperty.call(objectInfoWrapper.ObjectToObjectInfoMap, objectName))
            .sort();

        // NO PROTOTYPE: A CHILD REFERENCE NAMED "constructor" MUST NOT READ AS AN OBJECT OF THE TREE
        const treeWrapper = new ObjectInfoWrapper();
        treeWrapper.ObjectToObjectInfoMap = Object.create(null);
        for (const objectName of objectNames) {
            treeWrapper.ObjectToObjectInfoMap[objectName] = objectInfoWrapper.ObjectToObjectInfoMap[objectName];
        }

        for (const objectName of objectNames) {

            const objectInfo = objectInfoWrapper.ObjectToObjectInfoMap[objectName];

            const queriesByKind: [SOQLQueryKind, string[]][] = [
                ['base', [this.buildSelectAllQuery(objectName, objectInfo)]],
                ['childToParent', this.buildChildToParentQueries(objectName, objectInfo, treeWrapper)],
                ['parentToChild', this.buildParentToChildSubqueries(objectName, objectInfo, treeWrapper)],
                ['recordType', this.buildRecordTypeFilteredQueries(objectName, objectInfo)]
            ];

            for (const [kind, templates] of queriesByKind) {
                templates.forEach((template, templateIndex) => {
                    const templateLines = template.split('\n');
                    treeQueries.push({
                        queryKey: `${objectName}:${kind}:${templateIndex}`,
                        objectApiName: objectName,
                        kind: kind,
                        notes: templateLines.filter(line => line.startsWith('-- ')).map(line => line.slice(3)),
                        text: templateLines.filter(line => !line.startsWith('-- ')).join('\n')
                    });
                });
            }

        }

        return treeQueries;

    }

    static generateSOQLTemplateMarkdown(objectInfoWrapper: ObjectInfoWrapper, timestamp: string): string {

        const objectNames = Object.keys(objectInfoWrapper.ObjectToObjectInfoMap).sort();

        const sections: string[] = [
            `# SOQL & SOSL Query Templates`,
            ``,
            `Generated: ${timestamp}`,
            `Objects: ${objectNames.join(', ')}`,
            ``,
            `---`,
        ];

        for (const objectName of objectNames) {
            const objectInfo = objectInfoWrapper.ObjectToObjectInfoMap[objectName];
            sections.push(this.buildObjectSection(objectName, objectInfo, objectInfoWrapper));
            sections.push(`---`);
        }

        return sections.join('\n');

    }

    static buildObjectSection(objectName: string, objectInfo: ObjectInfo, objectInfoWrapper: ObjectInfoWrapper): string {

        const sections: string[] = [
            ``,
            `## ${objectName}`,
            ``,
            `### Base Query`,
            ``,
            `\`\`\`sql`,
            this.buildSelectAllQuery(objectName, objectInfo),
            `\`\`\``,
            ``,
        ];

        const childToParentQueries = this.buildChildToParentQueries(objectName, objectInfo, objectInfoWrapper);
        if (childToParentQueries.length > 0) {
            sections.push(`### Child-to-Parent Queries`);
            sections.push(``);
            for (const query of childToParentQueries) {
                sections.push(`\`\`\`sql`);
                sections.push(query);
                sections.push(`\`\`\``);
                sections.push(``);
            }
        }

        const parentToChildQueries = this.buildParentToChildSubqueries(objectName, objectInfo, objectInfoWrapper);
        if (parentToChildQueries.length > 0) {
            sections.push(`### Parent-to-Child Queries`);
            sections.push(``);
            for (const query of parentToChildQueries) {
                sections.push(`\`\`\`sql`);
                sections.push(query);
                sections.push(`\`\`\``);
                sections.push(``);
            }
        }

        const recordTypeQueries = this.buildRecordTypeFilteredQueries(objectName, objectInfo);
        if (recordTypeQueries.length > 0) {
            sections.push(`### Record Type Filtered Queries`);
            sections.push(``);
            for (const query of recordTypeQueries) {
                sections.push(`\`\`\`sql`);
                sections.push(query);
                sections.push(`\`\`\``);
                sections.push(``);
            }
        }

        sections.push(`### SOSL Template`);
        sections.push(``);
        sections.push(`\`\`\`sosl`);
        sections.push(this.buildSOSLTemplate(objectName, objectInfo));
        sections.push(`\`\`\``);
        sections.push(``);

        return sections.join('\n');

    }

    /*
        The template is a file to read rather than run, but each name below comes from workspace XML,
        and a line break in one writes a query line of its author's choosing. A field or record type
        the recipe refuses (#120) is left out of the template too, so the two agree (#164).
    */
    static getWritableFields(objectInfo: ObjectInfo): FieldInfo[] {

        return (objectInfo.Fields ?? []).filter(f => SalesforceApiName.isApiName(f.fieldName));

    }

    /*
        A person's compound Name is never a recipe field (#114), so it is not in Fields, but it is
        the column that says which record a row is. It is selected straight after Id.
    */
    static getCompoundNameFieldNames(objectName: string, objectInfo: ObjectInfo | undefined): string[] {

        const hasOwnNameField = (objectInfo?.Fields ?? []).some(f => f.fieldName === 'Name');
        return PersonNameObjects.includes(objectName) && !hasOwnNameField ? ['Name'] : [];

    }

    /*
        A standard compound address is never a recipe field either (#694), only its parts, yet it
        is the one column that reads the whole address, selected after the fields. A person
        account's is selected only when its parts are in Fields: in an org without person accounts
        the column does not exist.
    */
    static getCompoundAddressFieldNames(objectName: string, objectInfo: ObjectInfo | undefined): string[] {

        const fieldApiNames = new Set((objectInfo?.Fields ?? []).map(f => f.fieldName));
        return StandardCompoundAddressFields.getAddressFields(objectName)
            .filter(addressField => !fieldApiNames.has(addressField.fieldApiName))
            .filter(addressField => !addressField.isWrittenOnlyWithItsFieldFile
                || fieldApiNames.has(CompoundComponentApiName.build(addressField.fieldApiName, 'Street')))
            .map(addressField => addressField.fieldApiName);

    }

    static buildSelectAllQuery(objectName: string, objectInfo: ObjectInfo): string {

        const fieldNames = this.getWritableFields(objectInfo).map(f => f.fieldName);
        const allFields = ['Id', ...this.getCompoundNameFieldNames(objectName, objectInfo), ...fieldNames, ...this.getCompoundAddressFieldNames(objectName, objectInfo)];
        return `SELECT ${allFields.join(',\n       ')}\nFROM ${objectName}`;

    }

    static buildChildToParentQueries(objectName: string, objectInfo: ObjectInfo, objectInfoWrapper: ObjectInfoWrapper): string[] {

        const lookupFields = this.getWritableFields(objectInfo).filter(f => LOOKUP_FIELD_TYPES.includes(f.type));
        const queries: string[] = [];

        for (const field of lookupFields) {

            const parentName = field.referenceTo;
            if (!SalesforceApiName.isApiName(parentName)) { continue; }

            const relationshipName = this.getRelationshipNameFromField(field);
            const parentInfo = objectInfoWrapper.ObjectToObjectInfoMap[parentName];

            let parentFieldTraversals: string[] = [];
            if (parentInfo?.Fields) {
                const parentFieldNames = this.getWritableFields(parentInfo)
                    .filter(f => !LOOKUP_FIELD_TYPES.includes(f.type))
                    .map(f => f.fieldName);
                parentFieldTraversals = [...this.getCompoundNameFieldNames(parentName, parentInfo), ...parentFieldNames, ...this.getCompoundAddressFieldNames(parentName, parentInfo)]
                    .slice(0, 5)
                    .map(parentFieldName => `${relationshipName}.${parentFieldName}`);
            }

            const selectFields = ['Id', field.fieldName, ...parentFieldTraversals];
            queries.push(
                `-- ${field.type} to ${parentName} via ${field.fieldName}\n` +
                `SELECT ${selectFields.join(',\n       ')}\n` +
                `FROM ${objectName}`
            );

        }

        return queries;

    }

    static buildParentToChildSubqueries(objectName: string, objectInfo: ObjectInfo, objectInfoWrapper: ObjectInfoWrapper): string[] {

        if (!objectInfo.RelationshipDetail?.childObjectToFieldReferences) { return []; }

        const queries: string[] = [];
        const childRefs = objectInfo.RelationshipDetail.childObjectToFieldReferences;

        for (const [childObjectName, lookupFieldNames] of Object.entries(childRefs)) {

            if (!(childObjectName in objectInfoWrapper.ObjectToObjectInfoMap)) { continue; }

            const childInfo = objectInfoWrapper.ObjectToObjectInfoMap[childObjectName];
            const childWritableFieldNames = (childInfo ? this.getWritableFields(childInfo) : [])
                .filter(f => !LOOKUP_FIELD_TYPES.includes(f.type))
                .map(f => f.fieldName);
            const childFields = [...this.getCompoundNameFieldNames(childObjectName, childInfo), ...childWritableFieldNames, ...this.getCompoundAddressFieldNames(childObjectName, childInfo)]
                .slice(0, 5);

            const childSelectFields = ['Id', ...childFields].join(', ');
            const childRelationshipName = this.deriveChildRelationshipName(childObjectName);
            const lookupFieldNote = lookupFieldNames.join(', ');

            queries.push(
                `-- Children: ${childObjectName} (via ${lookupFieldNote})\n` +
                `-- Note: Verify '${childRelationshipName}' is the correct Child Relationship Name\n` +
                `SELECT Id,\n` +
                `    (SELECT ${childSelectFields}\n` +
                `     FROM ${childRelationshipName})\n` +
                `FROM ${objectName}`
            );

        }

        return queries;

    }

    static buildRecordTypeFilteredQueries(objectName: string, objectInfo: ObjectInfo): string[] {

        const writableDeveloperNames = Object.keys(objectInfo.RecordTypesMap ?? {}).filter(developerName => SalesforceApiName.isApiName(developerName));
        if (writableDeveloperNames.length === 0) { return []; }

        const fieldNames = this.getWritableFields(objectInfo)
            .filter(f => !LOOKUP_FIELD_TYPES.includes(f.type))
            .map(f => f.fieldName);

        const selectFields = ['Id', ...this.getCompoundNameFieldNames(objectName, objectInfo), ...fieldNames, ...this.getCompoundAddressFieldNames(objectName, objectInfo)].join(',\n       ');

        return writableDeveloperNames.map(developerName =>
            `-- Record Type: ${developerName}\n` +
            `SELECT ${selectFields}\n` +
            `FROM ${objectName}\n` +
            `WHERE RecordType.DeveloperName = '${developerName}'`
        );

    }

    static buildSOSLTemplate(objectName: string, objectInfo: ObjectInfo): string {

        const textFields = this.getWritableFields(objectInfo)
            .filter(f => TEXT_FIELD_TYPES.includes(f.type))
            .map(f => f.fieldName);

        const returningFields = ['Id', ...textFields].join(', ');
        return `FIND {searchTerm} IN ALL FIELDS\nRETURNING ${objectName}(${returningFields})`;

    }

    static getRelationshipNameFromField(fieldInfo: Pick<FieldInfo, 'fieldName'>): string {

        const fieldName = fieldInfo.fieldName;

        if (fieldName.endsWith('Id') && !fieldName.includes('__')) {
            return fieldName.slice(0, -2);
        }

        if (fieldName.endsWith('__c')) {
            return `${fieldName.slice(0, -'__c'.length)}__r`;
        }

        return fieldName;

    }

    static deriveChildRelationshipName(childObjectName: string): string {

        if (childObjectName.endsWith('__c')) {
            const baseName = childObjectName.replace('__c', '');
            return `${baseName}s__r`;
        }

        return `${childObjectName}s`;

    }

}
