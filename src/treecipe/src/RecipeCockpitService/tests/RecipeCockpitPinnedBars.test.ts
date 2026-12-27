import * as matchers from 'jest-extended';
expect.extend(matchers);


/*
    #753: the Target Org Manager, the Treecipe dropdown, the shown card's header and its tab strip
    stay at the top while a tab scrolls, each under the ones above it, and each is compact only
    while it is held there. There is no layout under jest, so a bar here is a resting place, a full
    height and a compact height, and the page is a scroll offset.
*/

// THE MODULE AS THIS SUITE CALLS IT: A PANEL MODULE IS CHECKED AGAINST THE DOM, WHICH jest'S TYPES DO NOT HOLD, SO IT IS REQUIRED RATHER THAN IMPORTED
type BarName = 'org' | 'picker' | 'header' | 'tabs';
type FakeElement = Record<string, unknown>;

interface PinnedBars {
    PINNED_BAR_NAMES: readonly BarName[];
    PINNED_BAR_COMPACT_ENTER_PIXELS: number;
    PINNED_BAR_COMPACT_EXIT_PIXELS: number;
    PINNED_BARS_SCROLL_GAP_PIXELS: number;
    startPinnedBars(readBarElement: (barName: BarName) => FakeElement | null): void;
    drawPinnedBars(): void;
    scrollPinnedBarToRest(barName: BarName): void;
    resetPinnedBars(): void;
    holdUnderPinnedBars(rowElement: FakeElement): void;
}

interface IFakeBar {
    restingTop: number;
    fullHeight: number;
    compactHeight: number;
    isRendered: boolean;
    classNames: Set<string>;
    // THE INLINE STYLE THE MODULE WROTE ON THIS BAR: ITS top AND, WHILE COMPACT, ITS SLACK AS margin-bottom
    styles: Record<string, string>;
    element: FakeElement;
}

interface IFakePage {
    pinnedBars: PinnedBars;
    bars: Partial<Record<BarName, IFakeBar>>;
    // THE INLINE STYLE WRITTEN ON <html>: ONLY scroll-padding-top
    documentStyles: Record<string, string>;
    windowListeners: Record<string, () => void>;
    frameCallbacks: Array<() => void>;
    observedElements: unknown[];
    documentClassNames: Set<string>;
    documentClassHistory: string[];
    fakeWindow: Record<string, unknown>;
    // WHAT THE BROWSER CALLS WHEN AN OBSERVED BAR CHANGES SIZE
    raiseBarResize: (resizedBars?: IFakeBar[]) => void;
    scrollTo: (scrollY: number) => void;
    readScrollY: () => number;
}

const COMPACT = 'pinnedCompact';

function buildFakePage(options: { hasAnimationFrame?: boolean; hasResizeObserver?: boolean } = {}): IFakePage {

    let scrollY = 0;
    const documentStyles: Record<string, string> = {};
    const windowListeners: Record<string, () => void> = {};
    const frameCallbacks: Array<() => void> = [];
    const observedElements: unknown[] = [];
    const documentClassNames = new Set<string>();
    const documentClassHistory: string[] = [];
    let resizeObserverCallback: (resizeEntries?: unknown[]) => void = () => undefined;

    const fakeWindow: Record<string, unknown> = {
        get scrollY() { return scrollY; },
        scrollTo(_scrollX: number, nextScrollY: number) { scrollY = nextScrollY; },
        addEventListener(eventType: string, listener: () => void) { windowListeners[eventType] = listener; }
    };

    if (options.hasAnimationFrame) {
        fakeWindow.requestAnimationFrame = (frameCallback: () => void) => { frameCallbacks.push(frameCallback); };
    }

    if (options.hasResizeObserver) {
        fakeWindow.ResizeObserver = function (observerCallback: (resizeEntries?: unknown[]) => void) {
            resizeObserverCallback = observerCallback;
            return { observe: (element: unknown) => { observedElements.push(element); }, disconnect: () => { observedElements.length = 0; } };
        };
    }

    const fakeDocument = {
        documentElement: {
            classList: {
                add: (className: string) => { documentClassNames.add(className); documentClassHistory.push('+' + className); },
                remove: (className: string) => { documentClassNames.delete(className); }
            },
            style: {
                setProperty: (propertyName: string, propertyValue: string) => { documentStyles[propertyName] = propertyValue; },
                removeProperty: (propertyName: string) => { delete documentStyles[propertyName]; }
            }
        }
    };

    Object.assign(globalThis, { window: fakeWindow, document: fakeDocument });

    let pinnedBars: PinnedBars | undefined;
    jest.isolateModules(() => { pinnedBars = require('../panel/shell/PinnedBars'); });

    const page: IFakePage = {
        pinnedBars: pinnedBars as PinnedBars,
        bars: {},
        documentStyles,
        windowListeners,
        frameCallbacks,
        observedElements,
        documentClassNames,
        documentClassHistory,
        fakeWindow,
        raiseBarResize: (resizedBars?: IFakeBar[]) => resizeObserverCallback(resizedBars?.map(bar => ({ target: bar.element }))),
        scrollTo: (nextScrollY: number) => { scrollY = nextScrollY; },
        readScrollY: () => scrollY
    };

    return page;

}

// A BAR RESTS UNDER A SIBLING WHOSE BOTTOM EDGE MOVES UP AS THE PAGE SCROLLS
function addBar(page: IFakePage, barName: BarName, restingTop: number, fullHeight: number, compactHeight: number): IFakeBar {

    const bar: IFakeBar = { restingTop, fullHeight, compactHeight, isRendered: true, classNames: new Set<string>(), styles: {}, element: {} };

    bar.element = {
        classList: {
            contains: (className: string) => bar.classNames.has(className),
            add: (className: string) => { bar.classNames.add(className); },
            remove: (className: string) => { bar.classNames.delete(className); }
        },
        style: {
            setProperty: (propertyName: string, propertyValue: string) => { bar.styles[propertyName] = propertyValue; },
            removeProperty: (propertyName: string) => { delete bar.styles[propertyName]; }
        },
        getClientRects: () => (bar.isRendered ? [{}] : []),
        getBoundingClientRect: () => ({ height: bar.classNames.has(COMPACT) ? bar.compactHeight : bar.fullHeight }),
        previousElementSibling: {
            getClientRects: () => [{}],
            getBoundingClientRect: () => ({ bottom: bar.restingTop - page.readScrollY() }),
            previousElementSibling: null
        },
        parentElement: null
    };

    page.bars[barName] = bar;

    return bar;

}

function startBars(page: IFakePage): void {

    page.pinnedBars.startPinnedBars(barName => page.bars[barName]?.element ?? null);

}

function drawAt(page: IFakePage, scrollY: number): void {

    page.scrollTo(scrollY);
    page.windowListeners['scroll']();

}

const isCompact = (bar: IFakeBar): boolean => bar.classNames.has(COMPACT);

describe('Recipe Cockpit pinned bars (#753)', () => {

    const windowBefore = (globalThis as Record<string, unknown>).window;
    const documentBefore = (globalThis as Record<string, unknown>).document;

    afterEach(() => {
        Object.assign(globalThis, { window: windowBefore, document: documentBefore });
    });

    describe('where each bar sticks', () => {

        it('puts each bar under the heights of the bars above it, and pads a scrolled-to row below the last one', () => {

            const page = buildFakePage();
            addBar(page, 'org', 90, 110, 50);
            addBar(page, 'picker', 320, 44, 44);
            addBar(page, 'header', 400, 64, 36);
            addBar(page, 'tabs', 464, 42, 38);
            startBars(page);

            drawAt(page, 0);

            // THE ORG SECTION STICKS AT THE TOP OF THE PANEL BY THE KIT'S OWN RULE, SO NO OFFSET IS WRITTEN FOR IT
            expect(page.bars.org?.styles).toEqual({});
            expect(page.bars.picker?.styles).toEqual({ top: '110px' });
            expect(page.bars.header?.styles).toEqual({ top: '154px' });
            expect(page.bars.tabs?.styles).toEqual({ top: '218px' });
            expect(page.documentStyles).toEqual({ 'scroll-padding-top': (260 + page.pinnedBars.PINNED_BARS_SCROLL_GAP_PIXELS) + 'px' });

        });

        it('measures the bars at their compact heights once they are held at the top', () => {

            const page = buildFakePage();
            const orgBar = addBar(page, 'org', 90, 110, 50);
            const pickerBar = addBar(page, 'picker', 320, 44, 44);
            const headerBar = addBar(page, 'header', 400, 64, 36);
            const tabsBar = addBar(page, 'tabs', 464, 42, 38);
            startBars(page);

            drawAt(page, 1000);

            [orgBar, pickerBar, headerBar, tabsBar].forEach(bar => expect(isCompact(bar)).toBeTrue());
            expect(page.bars.picker?.styles['top']).toBe('50px');
            expect(page.bars.header?.styles['top']).toBe('94px');
            expect(page.bars.tabs?.styles['top']).toBe('130px');
            expect(page.documentStyles['scroll-padding-top']).toBe((168 + page.pinnedBars.PINNED_BARS_SCROLL_GAP_PIXELS) + 'px');

        });

        it('gives back the height a compact bar lost as its slack, so nothing below it moves', () => {

            const page = buildFakePage();
            addBar(page, 'org', 90, 110, 50);
            addBar(page, 'picker', 320, 44, 44);
            startBars(page);

            drawAt(page, 1000);

            expect(page.bars.org?.styles['margin-bottom']).toBe('60px');
            expect(page.bars.picker?.styles['margin-bottom']).toBeUndefined();

        });

        it('never writes a negative slack for a bar that is taller when compact', () => {

            const page = buildFakePage();
            addBar(page, 'org', 90, 50, 53);
            startBars(page);

            drawAt(page, 1000);

            expect(page.bars.org?.styles['margin-bottom']).toBeUndefined();

        });

    });

    describe('a row held under the bars (#839)', () => {

        // A ROW INSIDE A TAB, SUCH AS A GENERATE VIEW'S Generate records AND Insert records: ONLY ITS INLINE STYLE AND WHETHER IT IS ON THE PAGE
        const addHeldRow = (page: IFakePage, renderedHeight?: number) => {
            const heldRow = { styles: {} as Record<string, string>, isConnected: true, element: {} as FakeElement };
            heldRow.element = {
                get isConnected() { return heldRow.isConnected; },
                // A ROW IN A HIDDEN VIEW HAS NO BOX; ONE ON SCREEN IS AS TALL AS ITS BUTTONS
                getClientRects: () => (renderedHeight === undefined ? [] : [{}]),
                getBoundingClientRect: () => ({ height: renderedHeight ?? 0 }),
                style: {
                    setProperty: (propertyName: string, propertyValue: string) => { heldRow.styles[propertyName] = propertyValue; },
                    removeProperty: (propertyName: string) => { delete heldRow.styles[propertyName]; }
                }
            };
            page.pinnedBars.holdUnderPinnedBars(heldRow.element);
            return heldRow;
        };

        it('sticks the row at the bottom of the stack, the same edge a scrolled-to row stops under, and follows the bars as they turn compact', () => {

            const page = buildFakePage();
            addBar(page, 'org', 90, 110, 50);
            addBar(page, 'picker', 320, 44, 44);
            addBar(page, 'header', 400, 64, 36);
            addBar(page, 'tabs', 464, 42, 38);
            startBars(page);
            const heldRow = addHeldRow(page);

            drawAt(page, 0);
            expect(heldRow.styles).toEqual({ top: '260px' });

            drawAt(page, 1000);
            expect(heldRow.styles).toEqual({ top: '168px' });

        });

        it('is given the stack\'s bottom at once when the bars were drawn before it was built, and none before any draw', () => {

            const page = buildFakePage();
            addBar(page, 'org', 90, 110, 50);
            startBars(page);
            const rowBeforeAnyDraw = addHeldRow(page);
            expect(rowBeforeAnyDraw.styles).toEqual({});

            drawAt(page, 0);
            const rowBuiltLater = addHeldRow(page);

            expect(rowBuiltLater.styles).toEqual({ top: '110px' });

        });

        it('sticks under the bars that are held only, not under one the panel was too short for', () => {

            const page = buildFakePage();
            page.fakeWindow.innerHeight = 400;
            addBar(page, 'org', 90, 110, 50);
            addBar(page, 'picker', 320, 44, 44);
            addBar(page, 'header', 400, 160, 160);
            startBars(page);
            const heldRow = addHeldRow(page);

            drawAt(page, 0);

            expect(page.bars.header?.classNames.has('pinnedReleased')).toBeTrue();
            expect(heldRow.styles).toEqual({ top: '154px' });

        });

        it('writes nothing more on a row taken off the page, and forgets every row with the model', () => {

            const page = buildFakePage();
            const orgBar = addBar(page, 'org', 90, 110, 50);
            startBars(page);
            const removedRow = addHeldRow(page);
            const keptRow = addHeldRow(page);
            drawAt(page, 0);

            removedRow.isConnected = false;
            orgBar.fullHeight = 130;
            drawAt(page, 0);
            expect(removedRow.styles).toEqual({ top: '110px' });
            expect(keptRow.styles).toEqual({ top: '130px' });

            page.pinnedBars.resetPinnedBars();
            expect(keptRow.styles).toEqual({});
            orgBar.fullHeight = 150;
            drawAt(page, 0);
            expect(keptRow.styles).toEqual({});
            // NOTHING KEPT THE ROW TAKEN OFF THE PAGE, SO THE RESET HAD NOTHING OF IT TO CLEAR: ITS DETACHED VIEW CAN BE COLLECTED
            expect(removedRow.styles).toEqual({ top: '110px' });

        });

        it('stops a row scrolled or tabbed to below the tallest held row on screen too, so a focused field is never behind the buttons', () => {

            const page = buildFakePage();
            addBar(page, 'org', 90, 110, 50);
            startBars(page);
            addHeldRow(page);
            const shownRow = addHeldRow(page, 36);
            addHeldRow(page, 30);

            drawAt(page, 0);
            expect(shownRow.styles).toEqual({ top: '110px' });
            expect(page.documentStyles['scroll-padding-top']).toBe((110 + 36 + page.pinnedBars.PINNED_BARS_SCROLL_GAP_PIXELS) + 'px');

            shownRow.isConnected = false;
            drawAt(page, 0);
            expect(page.documentStyles['scroll-padding-top']).toBe((110 + 30 + page.pinnedBars.PINNED_BARS_SCROLL_GAP_PIXELS) + 'px');

        });

    });

    describe('when a bar is compact', () => {

        it('leaves every bar full size at the top of the panel', () => {

            const page = buildFakePage();
            const orgBar = addBar(page, 'org', 0, 110, 50);
            const headerBar = addBar(page, 'header', 400, 64, 36);
            startBars(page);

            drawAt(page, 0);

            expect(isCompact(orgBar)).toBeFalse();
            expect(isCompact(headerBar)).toBeFalse();
            expect(page.bars.org?.styles['margin-bottom']).toBeUndefined();

        });

        it('shrinks a bar only once it has scrolled past its resting place by the enter distance', () => {

            const page = buildFakePage();
            const orgBar = addBar(page, 'org', 90, 110, 50);
            startBars(page);
            const enterScrollY = 90 + page.pinnedBars.PINNED_BAR_COMPACT_ENTER_PIXELS;

            drawAt(page, enterScrollY);
            expect(isCompact(orgBar)).toBeFalse();

            drawAt(page, enterScrollY + 1);
            expect(isCompact(orgBar)).toBeTrue();

        });

        it('shrinks a lower bar while the bars above it are still on their way up', () => {

            const page = buildFakePage();
            const orgBar = addBar(page, 'org', 90, 110, 50);
            const headerBar = addBar(page, 'header', 400, 64, 36);
            startBars(page);

            // THE ORG BAR IS HELD AND COMPACT (50px); THE HEADER RESTS AT 400, SO IT IS HELD ONCE 350 HAS SCROLLED BY
            drawAt(page, 350 + page.pinnedBars.PINNED_BAR_COMPACT_ENTER_PIXELS);
            expect(isCompact(orgBar)).toBeTrue();
            expect(isCompact(headerBar)).toBeFalse();

            drawAt(page, 351 + page.pinnedBars.PINNED_BAR_COMPACT_ENTER_PIXELS);
            expect(isCompact(headerBar)).toBeTrue();

        });

        it('keeps a compact bar compact until it is back within the exit distance, so a slow scroll across the edge never flickers', () => {

            const page = buildFakePage();
            const orgBar = addBar(page, 'org', 90, 110, 50);
            startBars(page);
            drawAt(page, 200);
            expect(isCompact(orgBar)).toBeTrue();

            const compactStates: boolean[] = [];
            for (let scrollY = 90 + page.pinnedBars.PINNED_BAR_COMPACT_ENTER_PIXELS; scrollY > 90 + page.pinnedBars.PINNED_BAR_COMPACT_EXIT_PIXELS; scrollY--) {
                drawAt(page, scrollY);
                compactStates.push(isCompact(orgBar));
            }
            expect(compactStates).toSatisfyAll((state: boolean) => state === true);

            drawAt(page, 90 + page.pinnedBars.PINNED_BAR_COMPACT_EXIT_PIXELS);
            expect(isCompact(orgBar)).toBeFalse();
            expect(page.bars.org?.styles['margin-bottom']).toBeUndefined();

        });

    });

    describe('bars that are not on screen', () => {

        it('pins nothing and pads nothing for a run with no bars at all', () => {

            const page = buildFakePage();
            startBars(page);

            drawAt(page, 500);

            expect(page.documentStyles).toEqual({});

        });

        it('skips a hidden bar, so the bars after it stick where it would have been', () => {

            const page = buildFakePage();
            addBar(page, 'org', 90, 110, 50);
            const pickerBar = addBar(page, 'picker', 320, 44, 44);
            addBar(page, 'header', 400, 64, 36);
            pickerBar.isRendered = false;
            startBars(page);

            drawAt(page, 1000);

            expect(isCompact(pickerBar)).toBeFalse();
            expect(page.bars.header?.styles['top']).toBe('50px');
            expect(page.bars.picker?.styles['top']).toBeUndefined();

        });

        it('returns a card\'s bars to full size when another card becomes the one shown', () => {

            const page = buildFakePage();
            const firstHeaderBar = addBar(page, 'header', 400, 64, 36);
            startBars(page);
            drawAt(page, 1000);
            expect(isCompact(firstHeaderBar)).toBeTrue();

            const secondHeaderBar = addBar(page, 'header', 400, 64, 36);
            drawAt(page, 1000);

            expect(isCompact(firstHeaderBar)).toBeFalse();
            expect(isCompact(secondHeaderBar)).toBeTrue();

        });

        it('forgets every bar and every value it wrote when a new model is drawn', () => {

            const page = buildFakePage({ hasResizeObserver: true });
            const orgBar = addBar(page, 'org', 90, 110, 50);
            startBars(page);
            drawAt(page, 1000);
            expect(page.observedElements).toHaveLength(1);

            page.pinnedBars.resetPinnedBars();

            expect(isCompact(orgBar)).toBeFalse();
            expect(orgBar.styles).toEqual({});
            expect(page.documentStyles).toEqual({});
            expect(page.documentClassNames.has('pinnedMeasuring')).toBeFalse();
            expect(page.observedElements).toBeEmpty();

        });

    });

    describe('a panel too small for every bar', () => {

        it('leaves a bar that would push the stack past half the panel, and every bar under it, to scroll away', () => {

            const page = buildFakePage();
            page.fakeWindow.innerHeight = 460;
            const orgBar = addBar(page, 'org', 90, 155, 96);
            const pickerBar = addBar(page, 'picker', 390, 80, 80);
            const headerBar = addBar(page, 'header', 510, 113, 95);
            const tabsBar = addBar(page, 'tabs', 625, 84, 81);
            startBars(page);

            drawAt(page, 2000);

            // 96 + 80 FITS IN 230; THE HEADER'S 113 MORE DOES NOT, AND THE TABS FOLLOW IT THOUGH THEY WOULD FIT WITHOUT IT
            expect(isCompact(orgBar)).toBeTrue();
            expect(isCompact(pickerBar)).toBeTrue();
            [headerBar, tabsBar].forEach(bar => {
                expect(bar.classNames.has('pinnedReleased')).toBeTrue();
                expect(isCompact(bar)).toBeFalse();
            });
            expect(page.bars.header?.styles['top']).toBeUndefined();
            expect(page.bars.tabs?.styles['top']).toBeUndefined();
            expect(page.documentStyles['scroll-padding-top']).toBe((176 + page.pinnedBars.PINNED_BARS_SCROLL_GAP_PIXELS) + 'px');

        });

        it('always holds the org section, however short the panel (#364)', () => {

            const page = buildFakePage();
            page.fakeWindow.innerHeight = 100;
            const orgBar = addBar(page, 'org', 90, 155, 96);
            startBars(page);

            drawAt(page, 2000);

            expect(orgBar.classNames.has('pinnedReleased')).toBeFalse();
            expect(isCompact(orgBar)).toBeTrue();

        });

        it('holds a released bar again once the panel is tall enough, and forgets the release with the model', () => {

            const page = buildFakePage();
            page.fakeWindow.innerHeight = 200;
            addBar(page, 'org', 90, 110, 50);
            const headerBar = addBar(page, 'header', 400, 64, 36);
            startBars(page);
            drawAt(page, 2000);
            expect(headerBar.classNames.has('pinnedReleased')).toBeTrue();

            page.fakeWindow.innerHeight = 900;
            drawAt(page, 2001);
            expect(headerBar.classNames.has('pinnedReleased')).toBeFalse();
            expect(isCompact(headerBar)).toBeTrue();

            // HELD AND COMPACT IT IS 36px UNDER THE ORG SECTION'S 50, WHICH NO LONGER FITS IN HALF OF 150
            page.fakeWindow.innerHeight = 150;
            drawAt(page, 2002);
            expect(headerBar.classNames.has('pinnedReleased')).toBeTrue();
            expect(isCompact(headerBar)).toBeFalse();
            page.pinnedBars.resetPinnedBars();
            expect(headerBar.classNames.has('pinnedReleased')).toBeFalse();

        });

    });

    describe('while a bar is measured', () => {

        it('marks the document so the browser anchors its scroll to nothing, and unmarks it once the slack is written', () => {

            const page = buildFakePage();
            addBar(page, 'org', 90, 110, 50);
            startBars(page);

            drawAt(page, 50);
            expect(page.documentClassHistory).toEqual([]);

            drawAt(page, 1000);
            expect(page.documentClassHistory).toEqual(['+pinnedMeasuring']);
            expect(page.documentClassNames.has('pinnedMeasuring')).toBeFalse();
            expect(page.bars.org?.styles['margin-bottom']).toBe('60px');

        });

        it('reads the margin a bar rests under from the bar itself, so it shrinks at its real resting place and not a margin early', () => {

            const page = buildFakePage();
            const orgBar = addBar(page, 'org', 76, 110, 50);
            // THE NOTICE BEFORE IT ENDS AT 76 AND HAS A 16px MARGIN, SO THE BAR RESTS AT 92
            Object.assign(orgBar.element, {
                getBoundingClientRect: () => ({ height: isCompact(orgBar) ? 50 : 110, top: Math.max(0, 92 - page.readScrollY()) })
            });
            startBars(page);
            drawAt(page, 0);

            drawAt(page, 92 + page.pinnedBars.PINNED_BAR_COMPACT_ENTER_PIXELS);
            expect(isCompact(orgBar)).toBeFalse();

            drawAt(page, 93 + page.pinnedBars.PINNED_BAR_COMPACT_ENTER_PIXELS);
            expect(isCompact(orgBar)).toBeTrue();

        });

    });

    describe('a tab chosen in the pinned strip', () => {

        it('scrolls the strip back to where it rests, so the new tab is read from its top', () => {

            const page = buildFakePage();
            addBar(page, 'org', 90, 110, 50);
            const tabsBar = addBar(page, 'tabs', 464, 42, 38);
            startBars(page);
            drawAt(page, 1000);
            expect(isCompact(tabsBar)).toBeTrue();

            page.pinnedBars.scrollPinnedBarToRest('tabs');

            // THE STRIP STICKS 50px DOWN AND RESTS AT 464
            expect(page.readScrollY()).toBe(414);
            expect(isCompact(tabsBar)).toBeFalse();

        });

        it('leaves the page where it is when the strip is resting', () => {

            const page = buildFakePage();
            addBar(page, 'tabs', 464, 42, 38);
            startBars(page);
            drawAt(page, 100);

            page.pinnedBars.scrollPinnedBarToRest('tabs');

            expect(page.readScrollY()).toBe(100);

        });

        it('does nothing for a card whose tab strip was never built', () => {

            const page = buildFakePage();
            startBars(page);
            drawAt(page, 100);

            expect(() => page.pinnedBars.scrollPinnedBarToRest('tabs')).not.toThrow();
            expect(page.readScrollY()).toBe(100);

        });

    });

    describe('when it draws', () => {

        it('draws once per frame however many scrolls the frame brought', () => {

            const page = buildFakePage({ hasAnimationFrame: true });
            const orgBar = addBar(page, 'org', 90, 110, 50);
            startBars(page);

            drawAt(page, 500);
            drawAt(page, 600);
            drawAt(page, 700);

            expect(page.frameCallbacks).toHaveLength(1);
            expect(isCompact(orgBar)).toBeFalse();

            page.frameCallbacks[0]();
            expect(isCompact(orgBar)).toBeTrue();

            drawAt(page, 800);
            expect(page.frameCallbacks).toHaveLength(2);

        });

        it('measures every bar at full size again when the panel is resized, since a new width can wrap a bar', () => {

            const page = buildFakePage();
            const orgBar = addBar(page, 'org', 90, 110, 50);
            startBars(page);
            drawAt(page, 1000);
            expect(page.bars.org?.styles['margin-bottom']).toBe('60px');

            orgBar.fullHeight = 150;
            orgBar.compactHeight = 96;
            page.windowListeners['resize']();

            expect(isCompact(orgBar)).toBeTrue();
            expect(page.bars.org?.styles['margin-bottom']).toBe('54px');

        });

        it('hears a new width from its observer where there is one, as a bar\'s new size', () => {

            const page = buildFakePage({ hasResizeObserver: true });
            const orgBar = addBar(page, 'org', 90, 110, 50);
            addBar(page, 'picker', 320, 44, 44);
            startBars(page);
            drawAt(page, 1000);

            orgBar.fullHeight = 150;
            orgBar.compactHeight = 96;
            page.raiseBarResize();

            expect(page.bars.org?.styles['margin-bottom']).toBe('54px');
            expect(page.bars.picker?.styles['top']).toBe('96px');

        });

        it('keeps a held bar compact when it is measured again inside the band between the exit and enter distances', () => {

            const page = buildFakePage({ hasResizeObserver: true });
            const orgBar = addBar(page, 'org', 90, 110, 50);
            startBars(page);
            drawAt(page, 200);
            drawAt(page, 90 + page.pinnedBars.PINNED_BAR_COMPACT_EXIT_PIXELS + 1);
            expect(isCompact(orgBar)).toBeTrue();

            page.raiseBarResize();

            expect(isCompact(orgBar)).toBeTrue();
            expect(page.bars.org?.styles['margin-bottom']).toBe('60px');

        });

        it('measures nothing again when the observer only reports the size the last draw gave a bar', () => {

            const page = buildFakePage({ hasResizeObserver: true });
            const orgBar = addBar(page, 'org', 90, 110, 50);
            startBars(page);
            drawAt(page, 1000);
            const classChangesBefore = page.documentClassHistory.length;

            page.raiseBarResize([orgBar]);
            expect(page.documentClassHistory).toHaveLength(classChangesBefore);

            orgBar.compactHeight = 70;
            page.raiseBarResize([orgBar]);
            expect(page.documentClassHistory.length).toBeGreaterThan(classChangesBefore);
            expect(orgBar.styles['margin-bottom']).toBe('40px');

        });

        it('judges which bars fit again when the panel\'s height changes, with or without an observer', () => {

            [true, false].forEach(hasResizeObserver => {

                const page = buildFakePage({ hasResizeObserver });
                page.fakeWindow.innerHeight = 900;
                addBar(page, 'org', 90, 110, 50);
                const headerBar = addBar(page, 'header', 400, 64, 36);
                startBars(page);
                drawAt(page, 2000);
                expect(isCompact(headerBar)).toBeTrue();

                page.fakeWindow.innerHeight = 150;
                page.windowListeners['resize']();

                expect({ hasResizeObserver, isReleased: headerBar.classNames.has('pinnedReleased') }).toEqual({ hasResizeObserver, isReleased: true });

            });

        });

        it('adds the top margin of what follows a bar to its slack, since the two margins collapse into the larger', () => {

            const page = buildFakePage();
            const orgBar = addBar(page, 'org', 90, 110, 50);
            Object.assign(orgBar.element, { nextElementSibling: { getClientRects: () => [{}], nextElementSibling: null } });
            page.fakeWindow.getComputedStyle = () => ({ marginTop: '9.6px' });
            startBars(page);

            drawAt(page, 1000);

            expect(orgBar.styles['margin-bottom']).toBe('69.6px');

        });

        it('watches each bar\'s size once, so an org list that arrives moves the bars under it', () => {

            const page = buildFakePage({ hasResizeObserver: true });
            addBar(page, 'org', 90, 110, 50);
            addBar(page, 'picker', 320, 44, 44);
            startBars(page);

            drawAt(page, 0);
            drawAt(page, 10);

            expect(page.observedElements).toHaveLength(2);

        });

        it('writes nothing before the panel has said where its bars are', () => {

            const page = buildFakePage();

            page.pinnedBars.drawPinnedBars();
            page.pinnedBars.scrollPinnedBarToRest('tabs');

            expect(page.documentStyles).toEqual({});

        });

        it('rests a bar with nothing drawn before it at the top of what holds it', () => {

            const page = buildFakePage();
            const headerBar = addBar(page, 'header', 0, 64, 36);
            Object.assign(headerBar.element, {
                previousElementSibling: null,
                // ITS OWN HOLDER DRAWS NO BOX (display: contents), SO THE HOLDER ABOVE THAT ONE SAYS WHERE IT RESTS
                parentElement: { getClientRects: () => [], parentElement: { getClientRects: () => [{}], getBoundingClientRect: () => ({ top: 400 - page.readScrollY() }), parentElement: null } }
            });
            startBars(page);

            drawAt(page, 400 + page.pinnedBars.PINNED_BAR_COMPACT_ENTER_PIXELS);
            expect(isCompact(headerBar)).toBeFalse();

            drawAt(page, 401 + page.pinnedBars.PINNED_BAR_COMPACT_ENTER_PIXELS);
            expect(isCompact(headerBar)).toBeTrue();

        });

    });

});
