import type { Meta, StoryObj } from "@storybook/react-vite";
import { useCollection } from "@ui/hooks/use-collection";
import { expect, fn, userEvent, within } from "storybook/test";
import type { SourceView } from "@/features/knowledge/model/knowledge";
import { catalogCollectionConfig } from "@/lib/catalog-collection";
import { withI18n } from "@/lib/story-i18n";
import { SourcesList } from "./sources-list";

const source = (over: Partial<SourceView>): SourceView => ({
  id: "s1",
  name: "Handbuch",
  kind: "url",
  status: "active",
  category: "support",
  url: "https://docs.example.com",
  sections: 84,
  ingested: "2026-12-04T09:00:00Z",
  created: "2026-11-20T09:00:00Z",
  scheduled: false,
  error: null,
  describedBy: "human",
  ...over,
});

const SOURCES: SourceView[] = [
  source({}),
  source({
    id: "s2",
    name: "Preisseite Wettbewerber",
    status: "ingesting",
    category: "sales",
    sections: 3,
  }),
  source({
    id: "s3",
    name: "Team-Wiki",
    kind: "collection",
    url: null,
    status: "failed",
    category: "ops",
    sections: 312,
  }),
];

const config = catalogCollectionConfig(SOURCES, {
  id: (x) => x.id,
  text: (x) => x.name,
  allLabel: "Alle",
  noGroupLabel: "Keine",
  categoryLabel: (category) => category,
});

function List({ sources, onOpen }: { sources: SourceView[]; onOpen: (id: string) => void }) {
  const model = useCollection(sources, config);
  return <SourcesList model={model} onOpen={onOpen} />;
}

const meta = {
  title: "Features/Knowledge/SourcesList",
  component: List,
  decorators: [withI18n],
  args: { sources: SOURCES, onOpen: fn() },
} satisfies Meta<typeof List>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement.querySelectorAll('[data-slot="kind-icon"]')).toHaveLength(3);
    await userEvent.click(canvas.getByText("Team-Wiki"));
    await expect(args.onOpen).toHaveBeenCalledWith("s3");
  },
};
