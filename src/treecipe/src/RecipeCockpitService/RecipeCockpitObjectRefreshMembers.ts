import { SalesforceApiName } from '../SalesforceApiName/SalesforceApiName';
import type { IMetadataDeployComponent } from './RecipeCockpitMetadataDeploy';
import type { ObjectRefreshKind } from './RecipeCockpitObjectRefreshConstants';

/*
    What a metadata action's ONE retrieve names (#806), decided before anything is retrieved.
    "Get latest metadata deltas" names the members the org's source tracking (SourceMember) lists
    for the object; "Get existing metadata detail from org" names the fields the org describes that
    the project has no file for. A standard field comes back only when it is named, which is why
    naming the object alone (#612) never offered one. The org's answers are untrusted: every name
    is held to SalesforceApiName before it reaches a package.xml. Imports no vscode.
*/

// MORE ROWS THAN ONE OBJECT'S TRACKED MEMBERS EVER NEED; THE QUERY ASKS FOR NO MORE
export const OBJECT_REFRESH_SOURCE_MEMBER_ROW_LIMIT = 2000;
// AN OBJECT HOLDS AT MOST 800 CUSTOM FIELDS AND A FEW HUNDRED STANDARD ONES: A DESCRIBE LONGER THAN THIS IS NOT ONE OBJECT'S
export const OBJECT_REFRESH_DESCRIBED_FIELD_LIMIT = 2000;

// THE SourceMember TYPE EACH KIND IS TRACKED AS; A CHILD'S MemberName IS <Object>.<Name>, A VALUE SET'S IS ITS OWN NAME
const OBJECT_CHILD_MEMBER_TYPE_KINDS: Readonly<Record<string, ObjectRefreshKind>> = Object.freeze({
    CustomField: 'fields',
    ValidationRule: 'validationRules',
    RecordType: 'recordTypes'
});

export class RecipeCockpitObjectRefreshMembers {

    /*
        The object's own row, its children by name, and the global value sets the object's project
        picklists use, by name, since a value set row names no object. A member the org deleted
        (IsNameObsolete) is not asked for: nothing is ever removed from the project.
    */
    static buildSourceMemberQuery(objectApiName: string, objectValueSetNames: readonly string[]): string {

        if ( !SalesforceApiName.isApiName(objectApiName) ) {
            throw new Error('The object\'s name is not an api name, so source tracking was not read.');
        }

        // "_" MATCHES ANY ONE CHARACTER IN A SOQL LIKE
        const likePattern = `${objectApiName.replace(/_/g, '\\_')}.%`;

        const quotedValueSetNames = objectValueSetNames.filter(valueSetName => SalesforceApiName.isApiName(valueSetName)).map(valueSetName => `'${valueSetName}'`);

        return 'SELECT MemberType, MemberName FROM SourceMember WHERE IsNameObsolete = false AND ('
            + `(MemberType = 'CustomObject' AND MemberName = '${objectApiName}')`
            + ` OR (MemberType IN ('CustomField', 'ValidationRule', 'RecordType') AND MemberName LIKE '${likePattern}')`
            + ( quotedValueSetNames.length > 0 ? ` OR (MemberType = 'GlobalValueSet' AND MemberName IN (${quotedValueSetNames.join(', ')}))` : '' )
            + `) ORDER BY MemberType, MemberName LIMIT ${OBJECT_REFRESH_SOURCE_MEMBER_ROW_LIMIT}`;

    }

    /*
        The retrieve's members from SourceMember's answer, for the ticked kinds only. The object's
        own row brings its custom fields, validation rules and record types whole, as #612 did. A
        global value set is named only when the object's project fields use it. An answer with no
        records list throws; a row out of shape, or for another object, is left out.
    */
    static readTrackedMembers(queryResult: unknown, objectApiName: string, kinds: readonly ObjectRefreshKind[], objectValueSetNames: readonly string[]): IMetadataDeployComponent[] {

        const queryRecords = typeof queryResult === 'object' && queryResult !== null ? ( queryResult as { records?: unknown } ).records : undefined;
        if ( !Array.isArray(queryRecords) ) {
            throw new Error('The org answered source tracking with no records list.');
        }

        const lowerObjectApiName = objectApiName.toLowerCase();
        const objectValueSetNameByLowerName = new Map(objectValueSetNames.map(valueSetName => [valueSetName.toLowerCase(), valueSetName] as const));
        const isObjectKindTicked = kinds.some(kind => kind !== 'globalValueSets');
        const componentsByKey = new Map<string, IMetadataDeployComponent>();
        const addComponent = (component: IMetadataDeployComponent) => componentsByKey.set(`${component.type}\n${component.member.toLowerCase()}`, component);

        queryRecords.slice(0, OBJECT_REFRESH_SOURCE_MEMBER_ROW_LIMIT).forEach(queryRecord => {

            const sourceMember = typeof queryRecord === 'object' && queryRecord !== null ? queryRecord as { MemberType?: unknown; MemberName?: unknown } : undefined;
            const memberType = sourceMember?.MemberType;
            const memberName = sourceMember?.MemberName;

            if ( typeof memberType !== 'string' || typeof memberName !== 'string' ) {
                return;
            }

            if ( memberType === 'GlobalValueSet' ) {
                const objectValueSetName = objectValueSetNameByLowerName.get(memberName.toLowerCase());
                if ( objectValueSetName && SalesforceApiName.isApiName(objectValueSetName) && kinds.includes('globalValueSets') ) {
                    addComponent({ type: 'GlobalValueSet', member: objectValueSetName });
                }
                return;
            }

            if ( memberType === 'CustomObject' ) {
                if ( memberName.toLowerCase() === lowerObjectApiName && isObjectKindTicked ) {
                    addComponent({ type: 'CustomObject', member: objectApiName });
                }
                return;
            }

            const dotIndex = memberName.indexOf('.');
            const childName = memberName.slice(dotIndex + 1);
            const childKind = Object.prototype.hasOwnProperty.call(OBJECT_CHILD_MEMBER_TYPE_KINDS, memberType) ? OBJECT_CHILD_MEMBER_TYPE_KINDS[memberType] : undefined;

            if ( !childKind || dotIndex < 0 || memberName.slice(0, dotIndex).toLowerCase() !== lowerObjectApiName || !SalesforceApiName.isApiName(childName) ) {
                return;
            }

            if ( kinds.includes(childKind) ) {
                addComponent({ type: memberType as IMetadataDeployComponent['type'], member: `${objectApiName}.${childName}` });
            }

        });

        return this.sortComponents([...componentsByKey.values()]);

    }

    /*
        The fields the org describes on the object that the project has no file for, by name as
        Salesforce reads names. A described name that is not an api name is left out.
    */
    static listMissingDescribedFields(describedFieldApiNames: readonly string[], projectFieldApiNames: readonly string[]): string[] {

        const projectLowerNames = new Set(projectFieldApiNames.map(fieldApiName => fieldApiName.toLowerCase()));
        const missingByLowerName = new Map<string, string>();

        describedFieldApiNames.slice(0, OBJECT_REFRESH_DESCRIBED_FIELD_LIMIT).forEach(fieldApiName => {
            if ( SalesforceApiName.isApiName(fieldApiName) && !projectLowerNames.has(fieldApiName.toLowerCase()) ) {
                missingByLowerName.set(fieldApiName.toLowerCase(), fieldApiName);
            }
        });

        return [...missingByLowerName.values()].sort((first, second) => first < second ? -1 : first > second ? 1 : 0);

    }

    // EACH FIELD NAMED AS <Object>.<Field>: THE ONLY WAY A RETRIEVE RETURNS A STANDARD FIELD
    static buildFieldComponents(objectApiName: string, fieldApiNames: readonly string[]): IMetadataDeployComponent[] {

        if ( !SalesforceApiName.isApiName(objectApiName) ) {
            throw new Error('The object\'s name is not an api name, so nothing was retrieved.');
        }

        return this.sortComponents(fieldApiNames
            .filter(fieldApiName => SalesforceApiName.isApiName(fieldApiName))
            .map(fieldApiName => ({ type: 'CustomField' as const, member: `${objectApiName}.${fieldApiName}` })));

    }

    private static sortComponents(components: IMetadataDeployComponent[]): IMetadataDeployComponent[] {

        const sortKey = (component: IMetadataDeployComponent) => `${component.type}\n${component.member}`;

        return components.sort((first, second) => sortKey(first) < sortKey(second) ? -1 : sortKey(first) > sortKey(second) ? 1 : 0);

    }

}
