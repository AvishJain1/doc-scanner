<div align="center">

<img src="icons/icon.svg" width="88" alt="Flatbed icon">

# Flatbed

**Turn photos of paper into clean PDFs. Everything happens on your device.**

Free, works offline, installs to your home screen, and needs no account.

[**Open Flatbed →**](https://avishjain1.github.io/doc-scanner/)

<img src="docs/screenshots/document.png" width="760" alt="A document on the glass">

</div>

## Why

Scanner apps ask you to upload your bank letters, then put a watermark on them. Flatbed does the whole job in the browser: it finds the page, straightens it, takes out the shadows and writes the PDF. Nothing is uploaded, because there's nowhere to upload it to.

## Features

- **Finds the page.** Edges are outlined live in the camera view and in photos you import. It can take the photo by itself once the page is still.
- **Straightens properly.** Flatbed works out the sheet's true shape from the perspective, so an A4 page photographed at an angle comes out as A4.
- **Four looks.** Colour, grey, black and white, or the photo as it was, with a lighter and darker slider. Shadows and yellow lamplight are removed.
- **Corners you can fix.** Drag them with a magnifier, or use the arrow keys.
- **Many pages.** Add, drag to reorder, rotate and delete, with undo.
- **Small, sharp PDFs.** Black and white pages are stored as single bits, not as a blurry JPEG. A4, Letter, or paper that matches the page.
- **Reads the text.** Copy the words out, save them as a file, and get PDFs you can search. It runs on your device.
- **Share** straight to another app where the browser allows it, or save pages as pictures.
- **Private.** Works offline, with no account and no watermark.

New here? A guided tour starts the first time you open it, and lives in Settings after that.

## Screenshots

<img src="docs/screenshots/edges.png" width="49%" alt="Adjusting a corner under the magnifier">
<img src="docs/screenshots/page.png" width="49%" alt="The same photo, flattened and cleaned">
<img src="docs/screenshots/empty.png" width="49%" alt="An empty scanner">
<img src="docs/screenshots/words.png" width="49%" alt="Text read from a page">
<img src="docs/screenshots/library.png" width="49%" alt="All scans">
<img src="docs/screenshots/phone-page.png" width="24%" alt="A page on a phone">
<img src="docs/screenshots/phone-edges.png" width="24%" alt="Adjusting edges on a phone">

"Try a sample" on the first screen gives you a photographed letter to play with, no camera needed.

## How it's built

- `js/detect.js` finds the page. It tries several outlines, some from edges and some from brightness, cuts each down to four corners, then moves each side onto the sharpest edge nearby so soft shadows don't fool it. The best-supported outline wins.
- `js/geometry.js` has the perspective sums. The page's real proportions come from its four corners, using the method in Zhang and He's whiteboard-scanning paper.
- `js/filters.js` estimates how bright the paper is across the page and divides it out. Black and white compares each pixel with the average around it.
- `js/pdf.js` writes the PDF by hand in a few dozen lines.
- `js/ocr.js` loads [Tesseract](https://github.com/naptha/tesseract.js) from `vendor/ocr/` when you first ask for text, about 7 MB, and keeps it for offline use. It's the only code here that isn't the app's own.
- `js/worker.js` runs all of that off the main thread.

The tests make up photos, tilted, angled, dim, faint and dark on light, and check that every corner is found to within 2% of the picture's width.

## Shortcuts

In the page view, `←` and `→` change page, `R` rotates and `Esc` goes back. In the camera, `Space` takes the photo. Corners and page order can be moved with the arrow keys.

## Limits

- Text reading knows printed English. Handwriting and other languages come out badly, and it needs a browser from the last few years.
- A page the same colour as the table, or one that runs off the photo, may need its corners set by hand.
- Scans live in this browser. Clearing site data deletes them, so save a PDF or make a backup in Settings.
- The camera needs `https://` or `localhost`.

## Run it locally

```bash
git clone https://github.com/AvishJain1/doc-scanner.git
cd doc-scanner
npm start   # serves http://localhost:8080 (needs Python 3)
npm test    # runs the logic tests (Node 20+)
```

There is nothing to install or build. If you change a file, bump `VERSION` in `sw.js` so installed copies update.

Fonts are bundled under the SIL Open Font License; the licence texts are in `fonts/`.
