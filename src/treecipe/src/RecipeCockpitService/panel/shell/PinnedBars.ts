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

    Every measurement is written on the bar it belongs to, never as a custom property on <html>:
    that restyles the whole document, a third of a second on a card with 1,600 field rows open.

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

// THE ROW A JUMP SCROLLS TO STOPS THIS FAR BELOW THE LAST BAR; UNTIL THE BARS ARE MEASURED THE KIT'S FIXED PADDING STANDS (#364)
export const PINNED_BARS_SCROLL_GAP_PIXELS = 8;

export type ReadPinnedBarElement = (barName: PinnedBarName) => HTMLElement | null;

let readBarElement: ReadPinnedBarElement | null = null;
let isDrawScheduled = false;
// SET WHEN A BAR'S SIZE OR THE PANEL'S WIDTH CHANGED: THE NEXT DRAW MEASURES EVERY BAR AT FULL SIZE FIRST, SINCE A NEW WIDTH CAN WRAP ONE
let isRemeasureDue = false;
let drawnBarElements: HTMLElement[] = [];
let barResizeObserver: ResizeObserver | null = null;
let observedBarElements: HTMLElement[] = [];
// WHAT IS WRITTEN ON EACH ELEMENT NOW, SO A SCROLL THAT CHANGES NOTHING WRITES NOTHING
const writtenStylesByElement: Map<HTMLElement, Record<string, string>> = new Map();
const stickyTopsByBarName: Record<string, number> = Object.create(null);
// EACH BAR'S HEIGHT AS THE LAST DRAW LEFT IT, SO THE OBSERVER CAN TELL A SIZE THIS MODULE SET FROM ONE THAT ARRIVED
let drawnHeightsByBarElement: WeakMap<Element, number> = new WeakMap();
// HOW FAR UNDER WHAT IS DRAWN BEFORE IT EACH BAR RESTS -- THE MARGIN BETWEEN THEM -- READ WHILE THE BAR IS RESTING
let restingGapsByBarElement: WeakMap<HTMLElement, number> = new WeakMap();
// ROWS INSIDE A TAB HELD UNDER THE BARS (#839), AND WHERE THE LAST DRAW LEFT THE STACK'S BOTTOM; NONE BEFORE THE FIRST DRAW, SO THE STYLESHEET'S OWN top STANDS
let heldRowElements: HTMLElement[] = [];
let stackBottomPixels: number | null = null;

export function startPinnedBars(readElement: ReadPinnedBarElement): void {

    readBarElement = readElement;

    window.addEventListener('scroll', schedulePinnedBarsDraw);
    // A NEW HEIGHT CHANGES WHICH BARS FIT; A NEW WIDTH CAN WRAP ONE, WHICH AN OBSERVER, WHERE THERE IS ONE, HEARS AS THE BAR'S NEW SIZE
    window.addEventListener('resize', typeof window.ResizeObserver === 'function' ? schedulePinnedBarsDraw : schedulePinnedBarsRemeasure);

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
        if (!barElement || !isRendered(barElement)) { return; }

        stickyTopsByBarName[barName] = stickyTop;

        isStackFull = isStackFull || (barName !== PINNED_BAR_AT_PANEL_TOP && stickyTop + readHeight(barElement) > window.innerHeight * PINNED_BARS_MAX_PANEL_SHARE);

        if (isStackFull) {
            barElement.classList.add(PINNED_BAR_RELEASED_CLASS);
            barElement.classList.remove(PINNED_BAR_COMPACT_CLASS);
            writeStyle(barElement, 'top', null);
            writeStyle(barElement, 'margin-bottom', null);
            releasedBarElements.push(barElement);
            return;
        }

        barElement.classList.remove(PINNED_BAR_RELEASED_CLASS);
        if (barName !== PINNED_BAR_AT_PANEL_TOP) { writeStyle(barElement, 'top', stickyTop + 'px'); }

        const isDrawnCompact = barElement.classList.contains(PINNED_BAR_COMPACT_CLASS);
        const isCompact = isDrawnCompact || remeasuredBarElements.indexOf(barElement) !== -1;
        const distancePastRest = stickyTop - readRestingTop(barElement, stickyTop, isDrawnCompact);
        const shouldBeCompact = distancePastRest > (isCompact ? PINNED_BAR_COMPACT_EXIT_PIXELS : PINNED_BAR_COMPACT_ENTER_PIXELS);

        if (shouldBeCompact && !isDrawnCompact) {
            const fullHeight = readHeight(barElement);
            document.documentElement.classList.add(PINNED_BARS_MEASURING_CLASS);
            barElement.classList.add(PINNED_BAR_COMPACT_CLASS);
            writeSlack(barElement, fullHeight - readHeight(barElement));
        }

        if (!shouldBeCompact && isCompact) {
            barElement.classList.remove(PINNED_BAR_COMPACT_CLASS);
            writeStyle(barElement, 'margin-bottom', null);
        }

        const barHeight = readHeight(barElement);
        drawnHeightsByBarElement.set(barElement, barHeight);
        barElements.push(barElement);
        stickyTop += barHeight;

    });

    // A BAR NO LONGER SHOWN -- ANOTHER TREECIPE WAS CHOSEN -- IS FULL SIZE AND FREE TO BE HELD WHEN IT IS SHOWN AGAIN
    drawnBarElements.forEach(function (barElement) {
        if (barElements.indexOf(barElement) === -1) {
            barElement.classList.remove(PINNED_BAR_COMPACT_CLASS);
            writeStyle(barElement, 'margin-bottom', null);
        }
        if (barElements.indexOf(barElement) === -1 && releasedBarElements.indexOf(barElement) === -1) { barElement.classList.remove(PINNED_BAR_RELEASED_CLASS); }
    });
    drawnBarElements = barElements.concat(releasedBarElements);
    document.documentElement.classList.remove(PINNED_BARS_MEASURING_CLASS);

    stackBottomPixels = barElements.length > 0 ? stickyTop : null;
    // A ROW TAKEN OFF THE PAGE IS FORGOTTEN WHOLE: A WRITTEN STYLE KEPT FOR IT WOULD KEEP ITS DETACHED VIEW, EVERY FIELD ROW OF IT, ALIVE
    heldRowElements = heldRowElements.filter(function (rowElement) {
        if (rowElement.isConnected !== false) { return true; }
        writtenStylesByElement.delete(rowElement);
        return false;
    });
    heldRowElements.forEach(writeHeldRowTop);
    // A ROW FOCUSED OR SCROLLED TO STOPS BELOW A HELD ROW ON SCREEN TOO, OR IT COULD SIT BEHIND THE BUTTONS (#839 review)
    const heldRowHeight = heldRowElements.filter(isRendered).reduce(function (tallestHeight, rowElement) { return Math.max(tallestHeight, readHeight(rowElement)); }, 0);
    writeStyle(document.documentElement, 'scroll-padding-top', barElements.length > 0 ? (stickyTop + heldRowHeight + PINNED_BARS_SCROLL_GAP_PIXELS) + 'px' : null);
    observeBarSizes(barElements);

}

/*
    A row inside a tab that stays in view while what holds it scrolls (#839): the stylesheet makes
    it sticky, and this writes its top on the row itself, at the bottom of the bars held now, the
    edge a row scrolled to stops under. A row taken off the page is dropped at the next draw.
*/
export function holdUnderPinnedBars(rowElement: HTMLElement): void {
    if (heldRowElements.indexOf(rowElement) === -1) { heldRowElements.push(rowElement); }
    writeHeldRowTop(rowElement);
}
function writeHeldRowTop(rowElement: HTMLElement): void {
    writeStyle(rowElement, 'top', stackBottomPixels === null ? null : stackBottomPixels + 'px');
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
    drawnHeightsByBarElement = new WeakMap();
    drawnBarElements = [];
    heldRowElements = [];
    stackBottomPixels = null;
    if (barResizeObserver) { barResizeObserver.disconnect(); }
    observedBarElements = [];

    Array.from(writtenStylesByElement.keys()).forEach(function (styledElement) {
        Object.keys(writtenStylesByElement.get(styledElement) || {}).forEach(function (propertyName) { writeStyle(styledElement, propertyName, null); });
    });
    // NO DRAW FOLLOWS A RESET TO TAKE THE MARK OFF
    document.documentElement.classList.remove(PINNED_BARS_MEASURING_CLASS);

}

// EVERY BAR AT FULL SIZE WITH NO SLACK; ANSWERS THE BARS THAT WERE COMPACT
function clearCompactBars(): HTMLElement[] {

    const compactBarElements = drawnBarElements.filter(function (barElement) { return barElement.classList.contains(PINNED_BAR_COMPACT_CLASS); });

    if (compactBarElements.length > 0) { document.documentElement.classList.add(PINNED_BARS_MEASURING_CLASS); }
    compactBarElements.forEach(function (barElement) {
        barElement.classList.remove(PINNED_BAR_COMPACT_CLASS);
        writeStyle(barElement, 'margin-bottom', null);
    });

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

    // THE FIRST HOLDER WITH A BOX: ONE THAT IS display: contents HAS NONE, AND ITS RECTANGLE WOULD READ AS THE TOP OF THE PAGE
    for (let holderElement = barElement.parentElement; holderElement; holderElement = holderElement.parentElement) {
        if (isRendered(holderElement)) { return holderElement.getBoundingClientRect().top; }
    }

    return 0;

}

/*
    The height a compact bar gave up, as space under it. A bar's bottom margin collapses with the
    top margin of what follows it (the org section's, with the Treecipes section's), so that
    margin is added: the larger of the two is what is drawn, and it must be the sum.
*/
function writeSlack(barElement: HTMLElement, slackPixels: number): void {

    if (!( slackPixels > 0 )) {
        writeStyle(barElement, 'margin-bottom', null);
        return;
    }

    writeStyle(barElement, 'margin-bottom', (slackPixels + readFollowingTopMargin(barElement)) + 'px');

}

function readFollowingTopMargin(barElement: HTMLElement): number {

    if (typeof window.getComputedStyle !== 'function') { return 0; }

    for (let siblingElement = barElement.nextElementSibling; siblingElement; siblingElement = siblingElement.nextElementSibling) {
        if (isRendered(siblingElement)) { return parseFloat(window.getComputedStyle(siblingElement).marginTop) || 0; }
    }

    return 0;

}

// THE PANEL'S ONLY STYLE WRITTEN BY SCRIPT: A HEIGHT IS KNOWN ONLY ONCE THE BAR IS LAID OUT, WRAPPED OR NOT
function writeStyle(styledElement: HTMLElement, propertyName: string, propertyValue: string | null): void {

    const writtenStyles = writtenStylesByElement.get(styledElement) || Object.create(null) as Record<string, string>;

    if (( writtenStyles[propertyName] || null ) === propertyValue) { return; }

    if (propertyValue === null) {
        delete writtenStyles[propertyName];
        styledElement.style.removeProperty(propertyName);
    } else {
        writtenStyles[propertyName] = propertyValue;
        styledElement.style.setProperty(propertyName, propertyValue);
    }

    if (Object.keys(writtenStyles).length > 0) { writtenStylesByElement.set(styledElement, writtenStyles); } else { writtenStylesByElement.delete(styledElement); }

}

// AN ORG LIST THAT ARRIVES, A NAME THAT IS RENAMED OR A NARROWER PANEL CHANGES A BAR'S HEIGHT WITHOUT A SCROLL
function observeBarSizes(barElements: HTMLElement[]): void {

    if (typeof window.ResizeObserver !== 'function') { return; }

    barElements.forEach(function (barElement) {
        if (observedBarElements.indexOf(barElement) !== -1) { return; }
        observedBarElements.push(barElement);
        barResizeObserver = barResizeObserver || new window.ResizeObserver(hearBarResizes);
        barResizeObserver.observe(barElement);
    });

}

// THE OBSERVER ALSO HEARS THE SIZE A DRAW JUST GAVE A BAR; ONLY A SIZE THAT ARRIVED FROM ELSEWHERE IS MEASURED AGAIN
function hearBarResizes(resizeEntries?: ResizeObserverEntry[]): void {

    const isEveryHeightAsDrawn = Array.isArray(resizeEntries) && resizeEntries.every(function (resizeEntry) {
        const drawnHeight = drawnHeightsByBarElement.get(resizeEntry.target);
        return drawnHeight !== undefined && Math.abs(resizeEntry.target.getBoundingClientRect().height - drawnHeight) < 0.5;
    });

    if (!isEveryHeightAsDrawn) { schedulePinnedBarsRemeasure(); }

}
