<p align="center"><img src="src/ui/logo.svg" width="96" alt=""></p>
<h1 align="center">Photo Tracer</h1>
<p align="center">Drop in a photo or a video and see what it gives away.</p>

![Photo Tracer with a photo open](docs/dark.png)

Your phone writes a lot more into a photo than the photo. The exact spot, the time, the phone model, sometimes your name. The tools that can read it usually dump 200 weird fields on you, or want you in a terminal.

I wanted something I could just throw a file at and get a normal answer, like this:

> Taken on 14 May 2026 at 09:15, with NIKON D750, near London (United Kingdom). It went through Adobe Photoshop 27.0 (Windows) and was changed on 2 June 2026.

The 200 weird fields are still there, right below, with a search box.

## Get it

Windows 10 or 11, 64-bit. Grab the setup file from [Releases](../../releases) and open it.

Windows will probably complain about an unknown publisher, because signing an app costs money and this is free. Click **More info**, then **Run anyway**. If you don't trust it, fair enough, the code is all here and you can build it yourself.

## What you can do with it

- Open photos (JPG, PNG, WEBP, HEIC, AVIF, RAW) and videos (MP4, MOV, MKV, WEBM, AVI and a few more), or a whole folder at once.
- See if a file came through TikTok, Instagram, Facebook, WhatsApp and so on, when they left a trace in it.
- Save a clean copy of a photo with the metadata gone. It checks the copy before giving it to you. Photos only for now, no videos.
- Spot things like a wrong file extension, an editing program, AI tools, or a second picture hidden inside the first.
- See which photos came from the same camera or the same spot.
- Paste a link to a post and see when it was made. Works for TikTok, Instagram, X, LinkedIn, Bluesky and Discord, because the date is hidden in the link. For YouTube, Reddit, X, Vimeo and Bluesky it can also get the public title, text and account.
- Save it all as a PDF.

Dark and light, five colors.

## Does it send my photos anywhere?

No. Everything is read on your PC and your original files are never touched.

It only goes online if you press one of these: the map button (opens the spot on OpenStreetMap), **Public details** for a link (asks YouTube, Reddit, X, Vimeo or Bluesky what they show everybody), and **Open in browser**.

## Before you ask

**I downloaded a TikTok and there's no location.** Yeah, apps like TikTok and Instagram usually wipe that when you upload. If it's not in the file, nobody can get it back.

**It says a file is "probably" from WhatsApp.** That means it only had the file name to go on, and anyone can rename a file.

**Can I trust what it says?** Mostly, but metadata can be edited. Good hint, bad proof.

**No preview for my iPhone photos?** Windows needs the HEVC extension to show HEIC files. The metadata still works without it.

## Build it

You need [Node.js](https://nodejs.org) 22 or newer.

```powershell
npm install
npm run setup    # downloads ExifTool and checks it's the real one
npm start
```

`npm test` and `npm run smoke` run the tests, `npm run build` makes the setup file in `dist`.

Name, colors and defaults live in `brand.json`, all the texts in `src/texts.js`. Everything in the two `samples` folders is made up.

## Found something broken?

Open an issue and paste what the app said. Check the text first and take out anything private, and please don't attach a photo that has your location in it.

## Thanks

[ExifTool](https://exiftool.org) by Phil Harvey does the heavy lifting, seriously, go look at it. City names come from [GeoNames](https://www.geonames.org). The code is vibe coded with Claude.

[MIT license](LICENSE), so do what you want with it. The other stuff inside is listed [here](THIRD-PARTY-NOTICES.md).
