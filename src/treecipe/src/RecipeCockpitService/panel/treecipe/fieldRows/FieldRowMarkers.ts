import type { CockpitFieldMarkerKind } from '../../../../CockpitKit/CockpitGlyphs';
import { ReadOnlyFields } from '../../../../ObjectInfoWrapper/ReadOnlyFields';
import {
    RECIPE_COCKPIT_FORMULA_MARKER_TITLE_SUFFIX,
    RECIPE_COCKPIT_REQUIRED_BY_FIELD_TITLE_SUFFIX,
    RECIPE_COCKPIT_REQUIRED_BY_STANDARD_TITLE_SUFFIX,
    RECIPE_COCKPIT_VALIDATION_RULE_MARKER_TITLE_INFIX
} from '../../../RecipeCockpitFieldRowsConstants';
import type { FieldMarkerFilterKind } from '../../../RecipeCockpitFieldRowsConstants';
import type { IFieldRowField } from './FieldRowTypes';

export type { FieldMarkerFilterKind };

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
    resolve(field: IFieldRowField): IFieldMarker | undefined;
}

// AN APPLIED RULE AND ONE NOT APPLIED BOTH NAME THE FIELD; A NAME IS LISTED ONCE, IN THE ORDER THE HOST POSTED
function readValidationRuleNames(field: IFieldRowField): string[] {

    const validationRules = field.validationRules;
    if (!validationRules) { return []; }

    const appliedRuleNames = Array.isArray(validationRules.appliedRuleNames) ? validationRules.appliedRuleNames : [];
    const notAppliedRuleNames = Array.isArray(validationRules.notAppliedRules) ? validationRules.notAppliedRules.map(notAppliedRule => notAppliedRule.ruleName) : [];

    return appliedRuleNames.concat(notAppliedRuleNames)
        .map(ruleName => String(ruleName))
        .filter((ruleName, ruleIndex, ruleNames) => ruleNames.indexOf(ruleName) === ruleIndex);

}

export const FIELD_MARKER_RULES: readonly IFieldMarkerRule[] = [
    {
        filterKind: 'required',
        reason: 'the host posts requiredBy only on a required field (#745); "field" is the field XML, any other source is drawn outlined',
        resolve: field => field.requiredBy === 'field'
            ? { markerKind: 'requiredByField', title: field.fieldApiName + RECIPE_COCKPIT_REQUIRED_BY_FIELD_TITLE_SUFFIX }
            : field.requiredBy === 'standard'
                ? { markerKind: 'requiredOtherwise', title: field.fieldApiName + RECIPE_COCKPIT_REQUIRED_BY_STANDARD_TITLE_SUFFIX }
                : undefined
    },
    {
        filterKind: 'validationRule',
        reason: 'an active rule names the field, whether or not the recipe applies it (#324, #325)',
        resolve: field => {
            const ruleNames = readValidationRuleNames(field);
            return ruleNames.length === 0 ? undefined : {
                markerKind: 'validationRule',
                title: field.fieldApiName + RECIPE_COCKPIT_VALIDATION_RULE_MARKER_TITLE_INFIX + ( ruleNames.length === 1 ? 'validation rule ' : 'validation rules ' ) + ruleNames.join(', ')
            };
        }
    },
    {
        filterKind: 'formula',
        reason: 'a formula field is written "READ ONLY -- formula" (#685), whatever its result type',
        resolve: field => ReadOnlyFields.readReason(field.recipeValue) === 'formula'
            ? { markerKind: 'formula', title: field.fieldApiName + RECIPE_COCKPIT_FORMULA_MARKER_TITLE_SUFFIX }
            : undefined
    }
];

export function readFieldMarkers(field: IFieldRowField): IFieldMarker[] {

    const fieldMarkers: IFieldMarker[] = [];
    FIELD_MARKER_RULES.forEach(function (fieldMarkerRule) {
        const fieldMarker = fieldMarkerRule.resolve(field);
        if (fieldMarker) { fieldMarkers.push(fieldMarker); }
    });
    return fieldMarkers;

}

export function hasFieldMarker(field: IFieldRowField, filterKind: FieldMarkerFilterKind): boolean {

    return FIELD_MARKER_RULES.some(fieldMarkerRule => fieldMarkerRule.filterKind === filterKind && fieldMarkerRule.resolve(field) !== undefined);

}
