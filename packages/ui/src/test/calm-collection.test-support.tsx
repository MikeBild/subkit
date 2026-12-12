import { useCollection } from "../hooks/use-collection";
import { Collection, type CollectionEntry } from "../organisms/collection";
export function Fixture({
  view,
  entries = [],
}: {
  view: "tiles" | "rows";
  entries?: CollectionEntry[];
}) {
  const model = useCollection(
    entries,
    { id: (item) => item.title, text: (item) => item.title, filters: [], groupings: [] },
    { defaultState: { view } },
  );
  return <Collection model={model} entry={(item) => item} />;
}
