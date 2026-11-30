## 1.9.2.7
- A photo now shows up the moment it arrives: an empty soft tile appears in the pill at once, and the picture fills it in as soon as it is opened. Before, the pill stayed blank for 2-3 seconds after the camera closed, and a second photo could sit invisible while the first was still being worked on.
- Big photos open faster: they are shrunk while being opened instead of opened at full size first.
- The background work (finding the page, preparing the final page) now waits whenever a new photo is arriving, so the screen always answers first. With the phone made 5x slower in testing, a photo's picture appears in about 1 second even while another page is being processed (it was about 4 seconds).
- Removing a photo while it is still opening, or a photo that cannot be read, now clears its tile cleanly.

## 1.9.2.6
- Open books: when the photo shows both pages of a spread, the scanner now finds the fold down the middle and keeps the one page that is whole in the picture (the other is usually cut off by the edge), instead of outlining both pages plus the table. It also works when the book was photographed sideways. A normal single page is never split.
- Scanning keeps up with you: while you take the next photo, the finished full-size page is already being prepared in the background, so pressing the check now saves almost at once (two pages went from about 1.2 s to 0.4 s).
- Pages you adjust are re-prepared in the background too.
- Not in this release: bending a curved or crumpled page flat. The outline still follows the page with straight sides, so a strongly wavy edge can still need a nudge of the corners (hold the page to adjust).

## 1.9.2.5
- The scanner now saves a plain PDF only. The text-recognition (Aa) and Word options are gone, so tapping the check saves straight away: two pages now save in about a second instead of many seconds per page.
- Faint print comes out readable. Soft or dim parts of a page (the curved side of a book, the far end of a tilted page) used to wash out to white in the cleaned scan; the cleanup now adjusts to how dark the print is in each area. Clean pages come out exactly as before.
- The app is smaller, because the text-recognition engine and its English and Bangla language files (about 15 MB) are no longer inside it. Word and Read as text for documents you open in the reader are unchanged.

## 1.9.2.4
- Fixed the scanner cutting into pages and straightening them wrongly, most of all on open books and tilted photos. The old finder could place a corner far inside the page. Each side of the outline is now snapped onto the real page edge (a straight-line fit on the strongest edge), so a wrong corner is pulled back to the true one, and a side is never left cutting through the writing if a clear edge sits just outside it.
- The scan is straightened using the real shape of the page in perspective (a page photographed at an angle no longer comes out stretched or squashed).
- The trim is now even on every side instead of pulling the corners toward the middle, so tilted pages are not cut more on one side.
- Much faster: pages on a plain background are found in about a tenth of a second (the slower neural finder only runs when the quick one isn't convincing, with at most a few tries instead of five every time). Saving no longer cleans the page twice.

## 1.9.2.3
- Smoother motion everywhere: one soft, decelerating curve is used for every transition (screens opening and closing, cards, the bottom pill, the toolbar, page turns), with slightly longer, calmer timings.
- Buttons and cards now sink a little under your finger and spring back.
- Opening a document or returning home fades and rises in instead of cutting.
- The processing bar now follows the page count instead of the work inside a page: it starts a quarter full, and every finished page adds an equal step, so the more pages you scan, the smaller each step.
- Page turns glide to a softer stop, and haptics are spaced a little wider so quick actions feel clean rather than buzzy.

## 1.9.2.2
- New light-mode accent: chocolate brown instead of dark blue (selection, progress bars, the selection bar, links and the chosen setting). Dark mode is unchanged.

## 1.9.2.1
- Tightened security: the app no longer allows inline scripts at all (it never needed them), and an EPUB can no longer unpack more than about 120 MB in total, so a damaged or hostile book can't freeze or crash the phone.
- Buttons, titles and labels (Clear, Open Document, the toolbar) can no longer be selected, so long-pressing them no longer shows the Copy / Translate menu. Text you read (Word, text, books, PDF text) and the boxes you type in can still be selected.
- Checked that removing a file really deletes its saved copy, and that the scanner's page finder and text reading still work with the stricter rules.

## 1.9.2
- Fixed the back button: the on-screen back and Android's back button did nothing after the 1.9.1.9 PDF.js security update, because closing a document crashed halfway. Closing now works with the new PDF.js, and going back always returns home even if something goes wrong while closing.
- Checked opening and going back for PDFs, book pages, EPUB, Word, slides, text and password-protected PDFs. Also checked closing the password box with back, and exiting from the home screen.
- Code check: no unused functions or styles remain.

## 1.9.1.9
- One swipe now turns exactly one page. Page turning is a single smooth ease: your finger drags the page, and on release it slides to the next page or back.
- Opens EPUB books as real pages (chapters, headings, bold and italic, lists, pictures, Bangla). Swipe to turn a page, or tap the left or right edge. The − and + buttons change the text size and the pages flow again. It remembers your page. Use "Open with Reader" on an .epub or pick one from Open.
- Read aloud for books: the speaker button reads from the page you are on with the phone's own voice (English, and Bangla if the phone has a Bangla voice), highlights the paragraph, turns the pages by itself, and the speed button switches 1×, 1.25×, 1.5× and 0.8×. Tap the speaker again to stop.
- Security: updated the PDF engine (PDF.js 6.2.108) to fix a published vulnerability in older versions.
- Removed the experimental .boox opening from 1.9.1.8.

## 1.9.1.8
- No more bounce after a page lands: swipes now finish with one smooth slide that stops exactly on the page.
- Opens `.boox` files, read-only. The format is not published, so Reader opens it as an archive and shows the PDF or the page pictures inside; if there is neither it says so.
- `.boox` files can be opened from other apps with "Open with Reader".

## 1.9.1.7
- Page turning is now a plain slide to the left or right: the page just moves with your finger, with no tilt effect.
- Nothing is restyled or redrawn while you swipe. The page counter, the tick and saving your place all happen after the swipe lands.
- Two pages on each side stay loaded, so turning to a nearby page shows it at once.

## 1.9.1.6
- Fixed the stutter when a swipe finishes: pages are now drawn one at a time in quiet moments, only the next and previous page are prepared, and a new swipe cancels pending drawing.
- Book pages are drawn at screen size instead of oversized, so they reach the screen without a stall (zooming still re-draws sharper).

## 1.9.1.5
- A book button in the top-right corner of the reader switches book pages on or off (it hides with the toolbar).
- Smoother page turns: pages are drawn only after a swipe settles, the next pages are prepared in order, and the page-turn sound of the phone's tick waits for the swipe to land.
- Pinch to zoom in book mode (up to 4x, sharp when you stop), double-tap to zoom in and out, and one finger moves a zoomed page. Swiping doesn't turn the page while it is zoomed.
- The app starts lighter: the PDF engine now loads only when you open a PDF.
