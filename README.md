# Telegram Archive Reader

Search a Telegram Desktop export in one offline HTML file. Find a message by text, author, tag or filename and open the photo or voice note next to it.

**[Download the ZIP](https://github.com/max-chad/telegram-archive-reader/archive/refs/heads/main.zip)**, extract it, then double-click **[START.html](START.html)**. The page runs in your browser without an account, a server or a build step.

## Try it with six fictional messages

Choose **Open demo chat** and search for `moon`. Two messages match. Set **Attachments** to **Photos** to find the sketch, then select **View photo**. Reset the filters to see the rest of the conversation.

![Two messages match “moon” in the fictional Saturday Astronomy Club chat. One includes a sketch.](docs/reader.png)

## Read your own export

Choose JSON when exporting a chat in Telegram Desktop. The reader accepts a single chat or the chat list from a full export.

| What you have | What to open |
| --- | --- |
| Messages only | Select the JSON file, usually `result.json`. |
| Messages and media | Choose the entire export folder or a ZIP that preserves the folder layout. |
| Several exports together | Select the relevant `result.json` or `channel*.json` when prompted. |
| HTML export | Export the chat again in JSON format. |

Search applies to the selected chat. The reader displays 60 results at a time. Use **Missing files** to find references to attachments that are absent from the selected export.

## Privacy and limits

- The page reads files locally. It makes no requests to Telegram, stores no chat history in browser storage and renders message text as text. Close the tab when you finish.
- Media previews load only when requested. The reader checks ZIP paths and checksums, and previews only supported image, audio and video formats. Codec support depends on your browser.
- Each JSON file can be up to 64 MiB. A preview inside a ZIP can be up to 128 MiB. For larger attachments or ZIP64, encrypted or split archives, extract the archive locally and select the folder. For larger JSON files, export a single chat or shorten the date range.
- Keep exports outside the repository. Use fictional messages when reporting a problem.

## Tests

Run `node --test` from the repository root with Node.js 24. The [tests](tests/reader.test.mjs) exercise the scripts embedded in the page, including malformed ZIP files, text rendering and the content security policy. No package installation is required.

This is an independent reader for Telegram Desktop exports.
