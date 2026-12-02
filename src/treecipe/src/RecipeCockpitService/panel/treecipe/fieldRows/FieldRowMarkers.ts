import type { CockpitFieldMarkerKind } from '../../../../CockpitKit/CockpitGlyphs';
import { ReadOnlyFields } from '../../../../ObjectInfoWrapper/ReadOnlyFields';
import {
    RECIPE_COCKPIT_ALSO_REQUIRED_BY_LAYOUT_TITLE_INFIX,
    RECIPE_COCKPIT_FORMULA_MARKER_TITLE_SUFFIX,
    RECIPE_COCKPIT_REQUIRED_BY_LAYOUT_TITLE_INFIX,
    RECIPE_COCKPIT_REQUIRED_BY_FIELD_TITLE_SUFFIX,
    RECIPE_COCKPIT_REQUIRED_BY_STANDARD_TITLE_SUFFIX,
    RECIPE_COCKPIT_VALIDATION_RULE_MARKER_TITLE_INFIX
} from '../../../RecipeCockpitFieldRowsConstants';
import { RECIPE_COCKPIT_FIELD_MARKER_FILTER_KINDS } from '../../../RecipeCockpitFieldRowsConstants';
import type { FieldMarkerFilterKind } from '../../../RecipeCockpitFieldRowsConstants';
import type { RequiredBy } from '../../../../ObjectInfoWrapper/StandardRequiredFields';
import type { IFieldValidationRules } from './FieldRowTypes';

// WHAT THE MARKER RULES READ OF A FIELD: THE TREECIPE TAB'S ROWS AND THE ADAPTER'S GENERATE NEW RECORDS ROWS (#748) BOTH CARRY IT
export interface IMarkedField {
    fieldApiName: string;
    recipeValue?: string;
    requiredBy?: RequiredBy;
    requiredByLayoutNames?: string[];
    validationRules?: IFieldValidationRules;
}

/*
    Which markers a field row carries (#747), as one named list the row draws and the object's
    Required, VR and Formula filters match on, so a box and a marker can never disagree. Each rule
    reads only what the host posted for the field.
*/

export interface IFieldMarker {
    markerKind: CockpitFieldMarkerKind;
    title: string;
}

interface IFieldMarkerRule {
    filterKind: FieldMarkerFilterKind;
    reason: string;
    resolve(field: IMarkedField): IFieldMarker | undefined;
}

// THE LAYOUT NAMES THE HOST POSTED (#746), EACH A STRING; WRITTEN ONLY AS TEXT
function readLayoutNames(field: IMarkedField): string[] {
    return Array.isArray(field.requiredByLayoutNames) ? field.requiredByLayoutNames.filter(layoutName => typeof layoutName === 'string' && layoutName.length > 0) : [];
}

function describeAlsoRequiredByLayouts(layoutNames: string[]): string {
    return layoutNames.length > 0 ? RECIPE_COCKPIT_ALSO_REQUIRED_BY_LAYOUT_TITLE_INFIX + layoutNames.join(', ') : '';
}

// AN APPLIED RULE AND ONE NOT APPLIED BOTH NAME THE FIELD; A NAME IS LISTED ONCE, IN THE ORDER THE HOST POSTED
function readValidationRuleNames(field: IMarkedField): string[] {

    const validationRules = field.validationRules;
    if (!validationRules) { return []; }

    const appliedRuleNames = Array.isArray(validationRules.appliedRuleNames) ? validationRules.appliedRuleNames : [];
    const notAppliedRuleNames = Array.isArray(validationRules.notAppliedRules) ? validationRules.notAppliedRules.map(notAppliedRule => notAppliedRule.ruleName) : [];

    return appliedRuleNames.concat(notAppliedRuleNames)
        .map(ruleName => String(ruleName))
        .filter((ruleName, ruleIndex, ruleNames) => ruleNames.indexOf(ruleName) === ruleIndex);

}

// KEYED BY EVERY KIND RECIPE_COCKPIT_FIELD_MARKER_FILTER_KINDS NAMES, SO A KIND WITHOUT ITS RULE DOES NOT COMPILE
const FIELD_MARKER_RULE_BY_KIND: Readonly<Record<FieldMarkerFilterKind, Omit<IFieldMarkerRule, 'filterKind'>>> = {
    required: {
        reason: 'the host posts requiredBy only on a required field (#745, #746); "field" is the field XML, any other source is drawn outlined, and the layouts are named whichever source wins',
        resolve: field => {
            const layoutNames = readLayoutNames(field);
            if ( field.requiredBy === 'field' ) {
                return { markerKind: 'requiredByField', title: field.fieldApiName + RECIPE_COCKPIT_REQUIRED_BY_FIELD_TITLE_SUFFIX + describeAlsoRequiredByLayouts(layoutNames) };
            }
            if ( field.requiredBy === 'standard' ) {
                return { markerKind: 'requiredOtherwise', title: field.fieldApiName + RECIPE_COCKPIT_REQUIRED_BY_STANDARD_TITLE_SUFFIX + describeAlsoRequiredByLayouts(layoutNames) };
            }
            return field.requiredBy === 'layout' && layoutNames.length > 0
                ? { markerKind: 'requiredOtherwise', title: field.fieldApiName + RECIPE_COCKPIT_REQUIRED_BY_LAYOUT_TITLE_INFIX + layoutNames.join(', ') }
                : undefined;
        }
    },
    validationRule: {
        reason: 'an active rule names the field, whether or not the recipe applies it (#324, #325)',
        resolve: field => {
            const ruleNames = readValidationRuleNames(field);
            return ruleNames.length === 0 ? undefined : {
                markerKind: 'validationRule',
                title: field.fieldApiName + RECIPE_COCKPIT_VALIDATION_RULE_MARKER_TITLE_INFIX + ( ruleNames.length === 1 ? 'validation rule ' : 'validation rules ' ) + ruleNames.join(', ')
            };
        }
    },
    formula: {
        reason: 'a formula field is written "READ ONLY -- formula" (#685), whatever its result type',
        resolve: field => ReadOnlyFields.readReason(field.recipeValue) === 'formula'
            ? { markerKind: 'formula', title: field.fieldApiName + RECIPE_COCKPIT_FORMULA_MARKER_TITLE_SUFFIX }
            : undefined
    }
};

export const FIELD_MARKER_RULES: readonly IFieldMarkerRule[] = RECIPE_COCKPIT_FIELD_MARKER_FILTER_KINDS.map(filterKind => ({ filterKind: filterKind, ...FIELD_MARKER_RULE_BY_KIND[filterKind] }));

export function readFieldMarkers(field: IMarkedField): IFieldMarker[] {

    const fieldMarkers: IFieldMarker[] = [];
    FIELD_MARKER_RULES.forEach(function (fieldMarkerRule) {
        const fieldMarker = fieldMarkerRule.resolve(field);
        if (fieldMarker) { fieldMarkers.push(fieldMarker); }
    });
    return fieldMarkers;

}

export function hasFieldMarker(field: IMarkedField, filterKind: FieldMarkerFilterKind): boolean {

    return FIELD_MARKER_RULES.some(fieldMarkerRule => fieldMarkerRule.filterKind === filterKind && fieldMarkerRule.resolve(field) !== undefined);

}
