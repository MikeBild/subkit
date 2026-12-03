# Field receipt binary intake

Run on managed Linux with Docker Compose, Node, Chromium, Python 3 and ImageMagick.

```sh
npm ci --prefix qa
bash qa/intake-binary/run.sh /path/to/empty-output-directory
```

The replay generates a valid synthetic PDF receipt and a camera-style JPEG. A field worker submits the PDF through the authenticated intake file endpoint, discards the response body before saving the server receipt, and resends the same offline operation twice. A separate member observes Intake and Files counts. The worker then submits the distinct JPEG with its own operation ID. The reviewer opens the attachment links in released Cockpit and uses the public Files readback to compare original SHA-256 hashes. The reviewer also retitles the PDF intake item and checks retention of the original metadata and binary.

The acknowledgement-loss boundary is deliberate response-body discard in the client. The runner does not emulate native camera capture, intercept network packets or alter the server clock. The fixtures contain only synthetic data.
