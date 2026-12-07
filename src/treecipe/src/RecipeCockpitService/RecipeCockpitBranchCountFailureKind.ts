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

// THE COLUMN AN INVALID_FIELD NAMES: "No such column 'Gadget__c' on entity …" OR "Didn't understand relationship 'Gadget__r' in field path"
const INVALID_FIELD_NAMED_PATTERN = /(?:No such column|Didn't understand relationship)\s+'([^']+)'/i;

// IN ORDER: A TIMEOUT IS SAID FIRST, SINCE A TIMED-OUT QUERY ECHOES THE SAME LOOKUPS A REFUSED ONE WOULD
export const BRANCH_COUNT_FAILURE_RULES: readonly IBranchCountFailureRule[] = Object.freeze([
    {
        name: 'queryTimeout',
        kind: 'timeout',
        reason: 'the org stopped the query: it ran too long',
        isMatch: (failureReason: string) => /\bQUERY_TIMEOUT\b/.test(failureReason)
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
        isMatch: (failureReason: string) => /\bINSUFFICIENT_ACCESS/.test(failureReason)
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
        reason: 'a lookup the count follows to reach the object is hidden from this user',
        isMatch: (failureReason: string, followedLookupFieldApiNames: readonly string[]) => {
            if ( !/\bINVALID_FIELD\b/.test(failureReason) ) { return false; }
            const namedColumn = INVALID_FIELD_NAMED_PATTERN.exec(failureReason);
            const lowerNamed = namedColumn ? namedColumn[1].split('.').map(namePart => namePart.toLowerCase()) : [];
            return followedLookupFieldApiNames.some(fieldApiName => listLookupSpellings(fieldApiName).some(spelling => lowerNamed.includes(spelling)));
        }
    }
]);

// A LOOKUP AS A QUERY CAN NAME IT: ITS FIELD (Gadget__c, AccountId) OR ITS RELATIONSHIP (Gadget__r, Account)
function listLookupSpellings(fieldApiName: string): string[] {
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

}
