# Write an app yourself

This page is for people who write HTML and JavaScript. You can also
[ask for an app in a chat](../README.md#apps).

An app is one HTML page. Put it in the data folder, which is `~/.clanki`, as `apps/parcels/index.html`.
The name of its folder has only lowercase letters, digits and single hyphens between them, and at most 64
characters. To give the app a name, add `apps/parcels/app.json` with `{ "name": "Parcels" }`. The app
then appears under Apps. Clanki does not check a page that you add yourself.

This example shows the parcels that are on the way, from a list `parcel` with the columns `shop`,
`expected` and `arrived`:

```html
<ul id="list"></ul>
<script>
  clanki.live(
    "SELECT shop, expected FROM entity_parcel WHERE arrived = ? ORDER BY expected",
    [false],
    (rows) => {
      document
        .getElementById("list")
        .replaceChildren(
          ...rows.map(({ shop, expected }) =>
            Object.assign(document.createElement("li"), { textContent: `${shop}: ${expected}` }),
          ),
        );
    },
  );
</script>
```

## Read data

An app asks for its data with SQL for SQLite. The table of `parcel` is `entity_parcel`, and a yes or no
in it is `1` or `0`. The values for each `?` come in a list. A query is one `SELECT`, may take 5 seconds,
and gives at most 5,000 rows.

- `clanki.live(query, values, show)` calls `show` with the rows now, and again when they change, at most
  about once a second. When the query fails, Clanki shows why at the bottom of the page. Give a function
  as the fourth argument to do that yourself. The function that `clanki.live` gives back ends it, such as
  before you start another one because the user picked a filter.
- `await clanki.sql(query, values)` gives the rows once, and throws an error that says why it failed.

## Limits

- An app can read everything under Data, and change nothing.
- It cannot load a script, font or image from elsewhere. Put CSS and JavaScript in the page, and images
  in `data:` addresses.
- On the iPhone, its links do nothing.
- In a browser and on the iPhone, a malicious app can still
  [send your data out](https://github.com/clanki-ai/assistant/issues/362), so only add pages that you
  trust.
