# Document extraction fixtures

These synthetic documents were generated for WRITE CHECK. Their sample prose and test images are dedicated to the public domain under CC0 1.0. They contain no student submissions or personal data.

- The DOCX was written with python-docx. LibreOffice Writer saved the DOCX as Word 97 binary DOC. Both contain a paragraph, two table cells, a page break, and the following paragraph.
- The Korean PDF was created with ReportLab. It has two pages, distinct positioned table-cell text, and a standard, unembedded Korean CID font. Reading its Hangul tests the deployment's local Adobe-Korea1 CMaps.
- The other PDFs were generated with ReportLab. One contains only a generated two-pixel image one is password-protected with the test password fixture-password, and one opens without a password but restricts text copying.
- Kordoc and rhwp wrote the HWPX and HWP from original Korean Markdown with a four-cell table between two paragraphs. Their default document format includes the conventional closing word “끝.”.
