# Bundled third-party code

| Package | Version | License | Used for |
|---|---|---|---|
| pypdf | 6.17.0 | BSD-3-Clause (`pypdf-LICENSE.txt`) | Reading text out of PDF attachments for content search |

Pure Python, copied unchanged from the published wheel. Nothing here is installed into Python;
the program adds this folder to its own import path only when it reads a PDF. If this folder is
missing, PDF search turns itself off and everything else keeps working.
