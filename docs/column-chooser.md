# Choosing the columns on a list

Built 3 Dec 2026 from Daniel's 2 Dec "Flow Dashboard Feedback": "can we make the grid so you can choose what is shown? This would be for each dash, so IH orders will have one layout and the 3PD ones will have another."

## What it does
- The three Orders lists (**All Orders**, **IH Orders**, **3PD Orders**) have a **Columns** button next to the filters. It lists every column with a tick box; untick one to hide it, tick it to bring it back. The button shows how many are showing (for example 14/19) once something is hidden.
- Each list keeps its own choice, so IH Orders and 3PD Orders can differ.
- **Back to the standard columns** at the bottom of the menu undoes the choice for that list.
- The **Order** column cannot be hidden, and at least one column always stays.
- **Export CSV** exports the columns that are showing.

## Where the choice is kept
In the browser, on that computer (`atamflow.cols.<list>`), the same way saved views already are. It does **not** follow a person to another computer or browser, and clearing browser data clears it. No database change was needed. If Daniel wants it to follow each person across devices, or a shared layout for everyone, that needs a small database table and is a separate piece of work.

## How to switch it on for another list
Pass `chooseColumns` to that list's `DataTable` (and `locked: true` on any column that must always show; `defaultHidden` lists columns hidden until someone chooses). Only the three Orders lists have it today.

## Tests
`src/lib/columnChoice.test.ts` (the rules: locked columns, at least one column, separate lists, defaults, damaged storage) and the browser suite (hide, remember after reload, separate list, reset).
