import { navigationLinks, type Point } from "../../model/places";
import { links } from "../../router";
import { toast, toastProblem } from "../../ui/toast";

const Icon = ({ name, title }: { name: string; title: string }) => <img src={`/static/icons/${name}.svg`} alt={title} />;

export function NavigationButtons({ name, point }: { name: string; point: Point | null }) {
  const page = new URL(links.locationSearch(name), location.origin).href;
  const outside = [
    ...navigationLinks(name, point, navigator.language.slice(0, 2)),
    { app: "WhatsApp", icon: "whatsapp", url: `https://wa.me/?text=${encodeURIComponent(page)}` },
  ];
  const share = async () => {
    try {
      if (typeof navigator.share === "function") return await navigator.share({ title: name, url: page });
      await navigator.clipboard.writeText(page);
      toast("Link copied to clipboard", { tone: "success" });
    } catch (error) {
      if ((error as Error).name !== "AbortError") toastProblem(error);
    }
  };
  return (
    <div className="navigation">
      {outside.map(({ app, icon, url }) => (
        <a key={app} className="button icon" href={url} target="_blank" rel="noopener noreferrer" title={app}><Icon name={icon} title={app} /></a>
      ))}
      <button className="button icon" title="Share" onClick={share}><Icon name="share" title="Share" /></button>
    </div>
  );
}
