/*
    Why a Branches tab count failed (#798): a timeout, a read the org refused, or anything else.
    The panel draws a failed Records cell by it, and the host's router takes "Find permission
    set…" only for a permission failure, so the rule lives here once. It imports nothing, so the
    panel bundle can import it.
*/

export type BranchCountFailureKind = 'timeout' | 'permission' | 'other';

interface IBranchCountFailureRule {
    name: string;
    kind: Exclude<BranchCountFailureKind, 'other'>;
    reason: string;
    isMatch(failureReason: string, followedLookupFieldApiNames: readonly string[]): boolean;
}

/*
    The column an org says it cannot read: "No such column 'OpportunityId' on entity 'Order'" or
    "Didn't understand relationship 'Opportunity' in field path". A field the user cannot see reads
    exactly as one that does not exist, and jsforce keeps the INVALID_FIELD code out of the
    message, so the text is what is matched.
*/
const NAMED_COLUMN_PATTERN = /(?:No such column|Didn't understand relationship)\s+'([^']+)'/i;

// IN ORDER: A TIMEOUT IS SAID FIRST, SINCE A TIMED-OUT QUERY ECHOES THE SAME LOOKUPS A REFUSED ONE WOULD. A CODE IS MATCHED, OR THE MESSAGE jsforce GIVES WITHOUT IT
export const BRANCH_COUNT_FAILURE_RULES: readonly IBranchCountFailureRule[] = Object.freeze([
    {
        name: 'queryTimeout',
        kind: 'timeout',
        reason: 'the org stopped the query: it ran too long',
        isMatch: (failureReason: string) => /\bQUERY_TIMEOUT\b|query request was running for too long/i.test(failureReason)
    },
    {
        name: 'requestTimeout',
        kind: 'timeout',
        reason: 'the socket or request timed out, or the run hit its own time limit',
        isMatch: (failureReason: string) => /\b(?:ETIMEDOUT|ESOCKETTIMEDOUT)\b|\btimed\s+out\b|\btimeout\b/i.test(failureReason)
    },
    {
        name: 'insufficientAccess',
        kind: 'permission',
        reason: 'the user the org is authorized as may not read the object',
        isMatch: (failureReason: string) => /\bINSUFFICIENT_ACCESS|insufficient access rights/i.test(failureReason)
    },
    {
        name: 'objectNotReadable',
        kind: 'permission',
        reason: 'the org does not offer the object to this user: it is missing, or not readable',
        isMatch: (failureReason: string) => /\bINVALID_TYPE\b|sObject type '[^']*' is not supported/i.test(failureReason)
    },
    {
        name: 'followedLookupNotReadable',
        kind: 'permission',
        reason: 'a lookup the count follows to reach the object is hidden from this user, most often by field-level security',
        isMatch: (failureReason: string, followedLookupFieldApiNames: readonly string[]) =>
            RecipeCockpitBranchCountFailureKind.findNamedField(failureReason, followedLookupFieldApiNames) !== undefined
    }
]);

// A LOOKUP AS A QUERY CAN NAME IT: ITS FIELD (Opportunity__c, OpportunityId) OR ITS RELATIONSHIP (Opportunity__r, Opportunity)
function listFieldSpellings(fieldApiName: string): string[] {
    const lowerName = fieldApiName.toLowerCase();
    const relationshipName = lowerName.endsWith('__c') ? lowerName.slice(0, -3) + '__r'
        : lowerName.endsWith('id') && lowerName.length > 2 ? lowerName.slice(0, -2)
            : lowerName;
    return [lowerName, relationshipName];
}

export class RecipeCockpitBranchCountFailureKind {

    static findRule(failureReason: string, followedLookupFieldApiNames: readonly string[]): IBranchCountFailureRule | undefined {
        return BRANCH_COUNT_FAILURE_RULES.find(failureRule => failureRule.isMatch(String(failureReason), followedLookupFieldApiNames));
    }

    static classify(failureReason: string, followedLookupFieldApiNames: readonly string[]): BranchCountFailureKind {
        return this.findRule(failureReason, followedLookupFieldApiNames)?.kind ?? 'other';
    }

    /*
        The field the org refused to read, as the caller spells it, when the column it names is one
        of the candidates: by field (OpportunityId, Opportunity__c) or by relationship (Opportunity,
        Opportunity__r), the first part of a path. Undefined for any other text.
    */
    static findNamedField(failureReason: string, candidateFieldApiNames: readonly string[]): string | undefined {

        const namedColumn = NAMED_COLUMN_PATTERN.exec(String(failureReason));
        if ( !namedColumn ) { return undefined; }

        const lowerNamed = namedColumn[1].split('.')[0].toLowerCase();
        return candidateFieldApiNames.find(fieldApiName => listFieldSpellings(fieldApiName).includes(lowerNamed));

    }

    // A FIELD COUNTED ALONE AND REFUSED: THE ORG NAMES IT AS A COLUMN IT DOES NOT HAVE, OR GIVES INVALID_FIELD WITHOUT A NAME
    static isFieldHidden(failureReason: string, fieldApiName: string): boolean {
        return this.findNamedField(failureReason, [fieldApiName]) !== undefined || /\bINVALID_FIELD\b/.test(String(failureReason));
    }

}
