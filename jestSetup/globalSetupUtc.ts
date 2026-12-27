/*
    CI runs in UTC, and the golden data sets and every date assertion were written there, so a run
    on a machine in another time zone failed them. Set once before Jest starts its workers, which
    inherit the parent's environment.
*/
export default function runEveryTestInUtc(): void {
    process.env.TZ = 'UTC';
}
