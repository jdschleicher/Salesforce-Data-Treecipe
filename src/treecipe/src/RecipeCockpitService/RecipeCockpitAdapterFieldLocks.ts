import { ReadOnlyFields } from '../ObjectInfoWrapper/ReadOnlyFields';
import { StandardDerivedFields } from '../ObjectInfoWrapper/StandardDerivedFields';
import {
    RECIPE_COCKPIT_UPDATER_FORMULA_REASON,
    RECIPE_COCKPIT_UPDATER_LOOKUP_REASON,
    RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON,
    RECIPE_COCKPIT_UPDATER_NOT_UPDATEABLE_REASON,
    RECIPE_COCKPIT_UPDATER_RECORD_TYPE_REASON,
    RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_FIELD_TYPES,
    RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON
} from './RecipeCockpitAdapterConstants';
import {
    RECIPE_COCKPIT_DERIVED_FIELD_REASON_PREFIX,
    RECIPE_COCKPIT_FIXED_VALUE_DEPENDENT_REASON_PREFIX,
    RECIPE_COCKPIT_FIXED_VALUE_LOOKUP_FIELD_TYPES,
    RECIPE_COCKPIT_READ_ONLY_REASON_PREFIX
} from './RecipeCockpitFieldRowsConstants';

// THE FIELD AS THE MODEL DRAWS IT: A ROW READ ONLY FROM THE RECIPE FILE HAS NO fieldType
export interface IAdapterLockedField {
    fieldApiName: string;
    fieldType?: string;
    recipeValue?: string;
    controllingField?: string;
}

// WHAT THE LOAD'S DESCRIBE SAYS OF A FIELD: THE PART OF INormalizedOrgField THE RULES READ
export interface IAdapterDescribedFieldFacts {
    fieldType: string;
    referenceTo: readonly string[];
    controllingField: string;
    isCalculated: boolean;
    isAutoNumber: boolean;
    isCreateable: boolean;
    isUpdateable: boolean;
}

// A LOADED RECORD IS UPDATED, A NEW ONE INSERTED: THE ORG ANSWERS FOR EACH SEPARATELY
export type AdapterFieldWriteKind = 'update' | 'insert';

export interface IAdapterFieldLockInput {
    objectApiName: string;
    field: IAdapterLockedField;
    // THE TREE WIRES THIS FIELD TO A PARENT OBJECT OF THE CARD
    isTreeLookup: boolean;
    // SET ONLY FOR A FIELD READ ONLY FROM THE RECIPE FILE, ONCE A LOAD DESCRIBED ITS OBJECT (#837)
    orgAnswer?: { describedField: IAdapterDescribedFieldFacts; writeKind: AdapterFieldWriteKind };
}

interface IAdapterFieldLockRule {
    name: string;
    findReason: (lockInput: IAdapterFieldLockInput) => string | undefined;
}

/*
    Why the Treecipe Adapter does not write a field (#415, #837), as one list of named rules run in
    order: the first that answers is the reason on the row. A field no rule names can be ticked,
    edited and given a faker value, whether or not the project has its field file. The panel draws
    its rows with this list and the host plans every column with it, so a forged request meets the
    rule the box was drawn with. Imports only host-free files, so the panel bundles it.

    recordType, lookup and dependentPicklist are not read-only fields: the Adapter does not move
    a record to another record type or another parent, and a dependent picklist's value is
    chosen by its controlling value.
*/
export class RecipeCockpitAdapterFieldLocks {

    static readonly rules: readonly IAdapterFieldLockRule[] = [
        {
            name: 'recordType',
            findReason: ({ field }) => field.fieldApiName === 'RecordTypeId' ? RECIPE_COCKPIT_UPDATER_RECORD_TYPE_REASON : undefined
        },
        {
            name: 'lookup',
            findReason: ({ field, isTreeLookup, orgAnswer }) => isTreeLookup
                    || RECIPE_COCKPIT_FIXED_VALUE_LOOKUP_FIELD_TYPES.includes(String(field.fieldType))
                    || orgAnswer?.describedField.fieldType === 'reference'
                    || ( orgAnswer?.describedField.referenceTo.length ?? 0 ) > 0
                ? RECIPE_COCKPIT_UPDATER_LOOKUP_REASON
                : undefined
        },
        {
            // WHAT SALESFORCE SETS FROM ANOTHER LOOKUP (#680): AN UPDATE THAT NAMED ONE WOULD BE REFUSED WHOLE
            name: 'derivedLookup',
            findReason: ({ objectApiName, field }) => {
                const derivedField = StandardDerivedFields.resolveDerivedField(objectApiName, field.fieldApiName);
                return derivedField ? `${RECIPE_COCKPIT_DERIVED_FIELD_REASON_PREFIX}${derivedField.throughFieldApiName}` : undefined;
            }
        },
        {
            // THE RECIPE LINE SAYS "READ ONLY -- <reason>" (#685): FORMULA, ROLL-UP SUMMARY, AUTO NUMBER, SET BY SALESFORCE
            name: 'readOnlyRecipeLine',
            findReason: ({ field }) => {
                const readOnlyReason = ReadOnlyFields.readReason(field.recipeValue);
                return readOnlyReason ? `${RECIPE_COCKPIT_READ_ONLY_REASON_PREFIX}${readOnlyReason}` : undefined;
            }
        },
        {
            name: 'dependentPicklist',
            findReason: ({ field, orgAnswer }) => {
                // THE ORG'S NAME IS CUT TO AN API NAME'S LENGTH BEFORE IT IS SHOWN
                const controllingField = field.controllingField || orgAnswer?.describedField.controllingField.slice(0, 80);
                return controllingField ? `${RECIPE_COCKPIT_FIXED_VALUE_DEPENDENT_REASON_PREFIX}${controllingField}` : undefined;
            }
        },
        {
            name: 'autoNumberOrRollUp',
            findReason: ({ field, orgAnswer }) => RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_FIELD_TYPES.includes(String(field.fieldType)) || orgAnswer?.describedField.isAutoNumber === true
                ? RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON
                : undefined
        },
        {
            name: 'formulaInOrg',
            findReason: ({ orgAnswer }) => orgAnswer?.describedField.isCalculated === true ? RECIPE_COCKPIT_UPDATER_FORMULA_REASON : undefined
        },
        {
            name: 'notWritableByThisUser',
            findReason: ({ orgAnswer }) => {
                if ( !orgAnswer ) {
                    return undefined;
                }
                if ( orgAnswer.writeKind === 'update' ) {
                    return orgAnswer.describedField.isUpdateable ? undefined : RECIPE_COCKPIT_UPDATER_NOT_UPDATEABLE_REASON;
                }
                return orgAnswer.describedField.isCreateable ? undefined : RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON;
            }
        }
    ];

    static findLockReason(lockInput: IAdapterFieldLockInput): string | undefined {

        for ( const rule of this.rules ) {
            const reason = rule.findReason(lockInput);
            if ( reason !== undefined ) {
                return reason;
            }
        }

        return undefined;

    }

}
