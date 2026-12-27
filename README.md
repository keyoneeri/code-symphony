# Code Symphony

Paste in code and hear it sung. Indentation sets the pitch, loops repeat, and mistakes sound like mistakes.

**[Listen to something](https://keyoneeri.github.io/code-symphony/)**

![An open book: code on the left page, the same code written as chant notation on the right](preview.png)

The left page is an editor. The right page is the same code as a page of chant, with your code as the words. Change the code while it plays and the music follows.

## What makes which sound

| In the code | In the music |
| --- | --- |
| Indentation | Pitch. Deeper lines sing higher |
| Names | A plucked string. The same name always gets the same note, so a variable you reuse becomes a motif |
| Keywords | Organ pedal. `return` and `break` land on a cadence |
| Strings | A choir, held longer for longer strings |
| Numbers | Bells |
| Comments | Whispering |
| A function | A tolling bell, and the harmony starts over |
| A loop | Its body is played again, two to four times, over a heartbeat |
| `if` and `else` | Left ear and right ear |
| Recursion | An echo |
| A mistake | Two pipes a semitone apart, going flat |
| An unclosed bracket or string | A wrong note that drones until the end |

The key comes from the code itself and the mode from its language: JavaScript is harmonic minor, Python is Phrygian, Ruby is Dorian. You can choose another mode, change the tempo, and save the result as a WAV file.

## Running it

There is nothing to install or build. Serve the folder with any static server and open it:

```
npx serve .
```

Tests need Node 20 or newer:

```
npm test
```

## How it is made

Plain JavaScript, with no libraries and no samples. `src/composer.js` reads the code and writes the score, `src/synth.js` builds every instrument from oscillators and noise, and `src/score.js` draws the notation.

It reads code well enough to follow its structure, but it is not a compiler. It catches unclosed brackets and strings, missing Python colons and doubled operators, not every possible mistake.

Your code is never uploaded. Everything happens in the browser.
