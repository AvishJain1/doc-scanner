// What the guided tour says. tour.js does the pointing.
export const TOUR = { key: 'flatbed', name: 'Flatbed', when: '#app > *', steps: [
  { on: ['[data-do=scan]'], at: '#/', title: 'Scan a page', text: 'Opens the camera. Hold it over the paper and it takes the picture when the page is steady.' },
  { on: ['[data-do=import]'], at: '#/', title: 'Or use a photo', text: 'Pick pictures you\'ve already taken. You can also drop them on this page.' },
  { at: '#/', title: 'Then Flatbed tidies up', text: 'It finds the edges, straightens the page and removes shadows. If it gets an edge wrong, open the page, press Edges and drag the corners.' },
  { on: ['.docs', '.bed'], at: '#/', title: 'Your scans', text: 'Finished documents are kept here, on this device only. Open one to add pages, change their order or read the text.' },
  { at: '#/', title: 'Save it', text: 'Inside a document, press PDF to save it. Read text lets you copy the words, and makes the PDF searchable.' },
  { on: ['[data-do=sample]'], at: '#/', title: 'Have a go', text: 'Try a sample shows the whole thing with a pretend letter.' },
  { on: ['[data-do=settings]'], at: '#/', title: 'Settings', text: 'Pick a paper size, make a backup, or see this tour again.' },
] };
