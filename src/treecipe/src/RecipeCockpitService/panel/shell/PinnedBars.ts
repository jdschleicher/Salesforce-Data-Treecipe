/*
    The bars that stay at the top of the panel while a tab scrolls (#753): the Target Org Manager,
    the Treecipe dropdown, the shown card's header and its tab strip, in that order. The stylesheet
    makes each one sticky; this module says how far down each one sticks and when it is compact.

    A bar is compact only once it has scrolled past its resting place and is held at the top, so
    nothing shrinks while the reader can still see it where it rests. What a bar loses in height it
    is given back as space under it (its "slack"), so the content below never moves when a bar
    shrinks or grows: a bar's resting place does not depend on whether it is compact, which is why
    the two can never chase each other.

    The card's bars are held only while the stack fits in half the panel: on a short or narrow
    panel, where the bars wrap, they would otherwise leave the reader almost nothing to read. The
    org section is always held, as it has been since #364.

    Imports nothing: the panel says where each bar is, and a test hands in elements of its own.
*/

export const PINNED_BAR_COMPACT_CLASS = 'pinnedCompact';

// TOP TO BOTTOM: EACH BAR STICKS UNDER THE ONES BEFORE IT
export const PINNED_BAR_NAMES = ['org', 'picker', 'header', 'tabs'] as const;
export type PinnedBarName = typeof PINNED_BAR_NAMES[number];
// THE ORG SECTION STICKS AT THE TOP OF THE PANEL, WHICH THE KIT'S OWN RULE SAYS (#364): IT HAS NO OFFSET TO MEASURE
const PINNED_BAR_AT_PANEL_TOP: PinnedBarName = 'org';

// A BAR SHRINKS ONCE ITS RESTING PLACE IS THIS FAR ABOVE WHERE IT STICKS, AND GROWS BACK ONLY WHEN IT IS THIS NEAR AGAIN
export const PINNED_BAR_COMPACT_ENTER_PIXELS = 12;
export const PINNED_BAR_COMPACT_EXIT_PIXELS = 2;

// A BAR THAT WOULD PUSH THE STACK PAST THIS SHARE OF THE PANEL'S HEIGHT, AND EVERY BAR UNDER IT, IS LEFT TO SCROLL AWAY
export const PINNED_BAR_RELEASED_CLASS = 'pinnedReleased';
export const PINNED_BARS_MAX_PANEL_SHARE = 0.5;

/*
    On <html> for as long as a bar is being measured: the browser's scroll anchoring would read the
    moment between a bar shrinking and its slack being written as content that moved, and scroll
    the page to follow it.
*/
export const PINNED_BARS_MEASURING_CLASS = 'pinnedMeasuring';

// THE ROW A JUMP SCROLLS TO STOPS THIS FAR BELOW THE LAST BAR
export const PINNED_BARS_SCROLL_GAP_PIXELS = 8;
// THE KIT'S SCROLL PADDING (#364), A FIXED GUESS IN :root UNTIL THE BARS ARE MEASURED
export const PINNED_BARS_SCROLL_PADDING_PROPERTY = '--sdt-pinned-org-section-scroll-padding';

export type ReadPinnedBarElement = (barName: PinnedBarName) => HTMLElement | null;

let readBarElement: ReadPinnedBarElement | null = null;
let isDrawScheduled = false;
// SET WHEN A BAR'S SIZE OR THE PANEL'S WIDTH CHANGED: THE NEXT DRAW MEASURES EVERY BAR AT FULL SIZE FIRST, SINCE A NEW WIDTH CAN WRAP ONE
let isRemeasureDue = false;
let drawnBarElements: HTMLElement[] = [];
let barResizeObserver: ResizeObserver | null = null;
let observedBarElements: HTMLElement[] = [];
// WHAT IS WRITTEN ON <html> NOW, SO A SCROLL THAT CHANGES NOTHING WRITES NOTHING
const writtenPropertyValues: Record<string, string> = Object.create(null);
const stickyTopsByBarName: Record<string, number> = Object.create(null);
// HOW FAR UNDER WHAT IS DRAWN BEFORE IT EACH BAR RESTS -- THE MARGIN BETWEEN THEM -- READ WHILE THE BAR IS RESTING
let restingGapsByBarElement: WeakMap<HTMLElement, number> = new WeakMap();

export function buildPinnedBarTopProperty(barName: PinnedBarName): string { return '--sdt-pinned-' + barName + '-top'; }
export function buildPinnedBarSlackProperty(barName: PinnedBarName): string { return '--sdt-pinned-' + barName + '-slack'; }

export function startPinnedBars(readElement: ReadPinnedBarElement): void {

    readBarElement = readElement;

    window.addEventListener('scroll', schedulePinnedBarsDraw);
    // AN OBSERVER, WHERE THERE IS ONE, ALREADY HEARS A NEW WIDTH AS A BAR'S NEW SIZE
    if (typeof window.ResizeObserver !== 'function') { window.addEventListener('resize', schedulePinnedBarsRemeasure); }

}

// ONE DRAW PER FRAME, HOWEVER MANY SCROLL EVENTS THE FRAME BROUGHT
export function schedulePinnedBarsDraw(): void {

    if (typeof window.requestAnimationFrame !== 'function') {
        drawPinnedBars();
        return;
    }

    if (isDrawScheduled) { return; }

    isDrawScheduled = true;
    window.requestAnimationFrame(function () {
        isDrawScheduled = false;
        drawPinnedBars();
    });

}

function schedulePinnedBarsRemeasure(): void {

    isRemeasureDue = true;
    schedulePinnedBarsDraw();

}

export function drawPinnedBars(): void {

    if (!readBarElement) { return; }

    // A BAR MEASURED AGAIN IS STILL A COMPACT BAR: IT IS JUDGED BY THE EXIT DISTANCE, SO A NEW SIZE NEVER GROWS A HELD BAR BACK
    const remeasuredBarElements = isRemeasureDue ? clearCompactBars() : [];
    isRemeasureDue = false;

    const barElements: HTMLElement[] = [];
    const releasedBarElements: HTMLElement[] = [];
    let stickyTop = 0;
    let isStackFull = false;

    PINNED_BAR_NAMES.forEach(function (barName) {

        const barElement = ( readBarElement as ReadPinnedBarElement )(barName);

        // A BAR NOT ON SCREEN -- NO ORG TO PICK, A CARD NEVER OPENED -- HOLDS NO PLACE IN THE STACK
        if (!barElement || !isRendered(barElement)) {
            if (barName !== PINNED_BAR_AT_PANEL_TOP) { writeProperty(buildPinnedBarTopProperty(barName), null); }
            writeProperty(buildPinnedBarSlackProperty(barName), null);
            return;
        }

        if (barName !== PINNED_BAR_AT_PANEL_TOP) { writeProperty(buildPinnedBarTopProperty(barName), stickyTop + 'px'); }
        stickyTopsByBarName[barName] = stickyTop;

        isStackFull = isStackFull || (barName !== PINNED_BAR_AT_PANEL_TOP && stickyTop + readHeight(barElement) > window.innerHeight * PINNED_BARS_MAX_PANEL_SHARE);

        if (isStackFull) {
            barElement.classList.add(PINNED_BAR_RELEASED_CLASS);
            barElement.classList.remove(PINNED_BAR_COMPACT_CLASS);
            writeProperty(buildPinnedBarTopProperty(barName), null);
            writeProperty(buildPinnedBarSlackProperty(barName), null);
            releasedBarElements.push(barElement);
            return;
        }

        barElement.classList.remove(PINNED_BAR_RELEASED_CLASS);

        const isDrawnCompact = barElement.classList.contains(PINNED_BAR_COMPACT_CLASS);
        const isCompact = isDrawnCompact || remeasuredBarElements.indexOf(barElement) !== -1;
        const distancePastRest = stickyTop - readRestingTop(barElement, stickyTop, isDrawnCompact);
        const shouldBeCompact = distancePastRest > (isCompact ? PINNED_BAR_COMPACT_EXIT_PIXELS : PINNED_BAR_COMPACT_ENTER_PIXELS);

        if (shouldBeCompact && !isDrawnCompact) {
            const fullHeight = readHeight(barElement);
            document.documentElement.classList.add(PINNED_BARS_MEASURING_CLASS);
            barElement.classList.add(PINNED_BAR_COMPACT_CLASS);
            writeProperty(buildPinnedBarSlackProperty(barName), Math.max(0, fullHeight - readHeight(barElement)) + 'px');
        }

        if (!shouldBeCompact && isCompact) {
            barElement.classList.remove(PINNED_BAR_COMPACT_CLASS);
            writeProperty(buildPinnedBarSlackProperty(barName), null);
        }

        barElements.push(barElement);
        stickyTop += readHeight(barElement);

    });

    // A BAR NO LONGER SHOWN -- ANOTHER TREECIPE WAS CHOSEN -- IS FULL SIZE AND FREE TO BE HELD WHEN IT IS SHOWN AGAIN
    drawnBarElements.forEach(function (barElement) {
        if (barElements.indexOf(barElement) === -1) { barElement.classList.remove(PINNED_BAR_COMPACT_CLASS); }
        if (barElements.indexOf(barElement) === -1 && releasedBarElements.indexOf(barElement) === -1) { barElement.classList.remove(PINNED_BAR_RELEASED_CLASS); }
    });
    drawnBarElements = barElements.concat(releasedBarElements);
    document.documentElement.classList.remove(PINNED_BARS_MEASURING_CLASS);

    writeProperty(PINNED_BARS_SCROLL_PADDING_PROPERTY, barElements.length > 0 ? (stickyTop + PINNED_BARS_SCROLL_GAP_PIXELS) + 'px' : null);
    observeBarSizes(barElements);

}

/*
    Scrolls a bar that is held at the top back to where it rests, so what is under it is read from
    its start: a tab chosen in the pinned strip opens at the top of that tab, not at the depth the
    last one was scrolled to. A bar already resting is left where it is.
*/
export function scrollPinnedBarToRest(barName: PinnedBarName): void {

    const barElement = readBarElement ? readBarElement(barName) : null;

    if (!barElement || !isRendered(barElement) || !barElement.classList.contains(PINNED_BAR_COMPACT_CLASS)) { return; }

    const distancePastRest = ( stickyTopsByBarName[barName] || 0 ) - readRestingTop(barElement, stickyTopsByBarName[barName] || 0, true);
    window.scrollTo(0, Math.max(0, window.scrollY - distancePastRest));
    drawPinnedBars();

}

// A NEW MODEL IS NEW ELEMENTS: NOTHING MEASURED FOR THE OLD ONES IS KEPT
export function resetPinnedBars(): void {

    clearCompactBars();
    drawnBarElements.forEach(function (barElement) { barElement.classList.remove(PINNED_BAR_RELEASED_CLASS); });
    isRemeasureDue = false;
    restingGapsByBarElement = new WeakMap();
    drawnBarElements = [];
    if (barResizeObserver) { barResizeObserver.disconnect(); }
    observedBarElements = [];

    Object.keys(writtenPropertyValues).forEach(function (propertyName) { writeProperty(propertyName, null); });

}

// EVERY BAR AT FULL SIZE WITH NO SLACK; ANSWERS THE BARS THAT WERE COMPACT
function clearCompactBars(): HTMLElement[] {

    const compactBarElements = drawnBarElements.filter(function (barElement) { return barElement.classList.contains(PINNED_BAR_COMPACT_CLASS); });

    if (compactBarElements.length > 0) { document.documentElement.classList.add(PINNED_BARS_MEASURING_CLASS); }
    compactBarElements.forEach(function (barElement) { barElement.classList.remove(PINNED_BAR_COMPACT_CLASS); });
    PINNED_BAR_NAMES.forEach(function (barName) { writeProperty(buildPinnedBarSlackProperty(barName), null); });

    return compactBarElements;

}

// A HIDDEN ELEMENT HAS NO BOX, AND ITS RECTANGLE WOULD READ AS THE TOP OF THE PAGE
function isRendered(element: Element): boolean {

    return typeof element.getClientRects === 'function' && element.getClientRects().length > 0;

}

// TO THE FRACTION OF A PIXEL: A ROUNDED HEIGHT WOULD MOVE WHAT IS BELOW BY THE ROUNDING
function readHeight(barElement: HTMLElement): number {

    return barElement.getBoundingClientRect().height;

}

/*
    Where a bar sits when nothing holds it: under what is drawn before it, else at the top of what
    holds it, plus the margin between the two. The margin is read from the bar's own place while
    it is resting below where it sticks, since a held bar's place says nothing of where it rests.
*/
function readRestingTop(barElement: HTMLElement, stickyTop: number, isCompact: boolean): number {

    const referenceEdge = readRestingReferenceEdge(barElement);
    const barTop = barElement.getBoundingClientRect().top;

    if (!isCompact && barTop > stickyTop + 1) { restingGapsByBarElement.set(barElement, barTop - referenceEdge); }

    return referenceEdge + ( restingGapsByBarElement.get(barElement) || 0 );

}

function readRestingReferenceEdge(barElement: HTMLElement): number {

    for (let siblingElement = barElement.previousElementSibling; siblingElement; siblingElement = siblingElement.previousElementSibling) {
        if (isRendered(siblingElement)) { return siblingElement.getBoundingClientRect().bottom; }
    }

    return barElement.parentElement ? barElement.parentElement.getBoundingClientRect().top : 0;

}

// THE PANEL'S ONLY STYLE WRITTEN BY SCRIPT: A HEIGHT IS KNOWN ONLY ONCE THE BAR IS LAID OUT, WRAPPED OR NOT
function writeProperty(propertyName: string, propertyValue: string | null): void {

    if (( writtenPropertyValues[propertyName] || null ) === propertyValue) { return; }

    if (propertyValue === null) {
        delete writtenPropertyValues[propertyName];
        document.documentElement.style.removeProperty(propertyName);
        return;
    }

    writtenPropertyValues[propertyName] = propertyValue;
    document.documentElement.style.setProperty(propertyName, propertyValue);

}

// AN ORG LIST THAT ARRIVES, A NAME THAT IS RENAMED OR A NARROWER PANEL CHANGES A BAR'S HEIGHT WITHOUT A SCROLL
function observeBarSizes(barElements: HTMLElement[]): void {

    if (typeof window.ResizeObserver !== 'function') { return; }

    barElements.forEach(function (barElement) {
        if (observedBarElements.indexOf(barElement) !== -1) { return; }
        observedBarElements.push(barElement);
        barResizeObserver = barResizeObserver || new window.ResizeObserver(schedulePinnedBarsRemeasure);
        barResizeObserver.observe(barElement);
    });

}
