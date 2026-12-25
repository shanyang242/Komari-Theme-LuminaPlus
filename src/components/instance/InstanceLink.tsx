import { Link, type LinkProps } from "react-router-dom";

export function InstanceLink({ uuid, ...props }: Omit<LinkProps, "to" | "state"> & { uuid: string }) {
  return <Link {...props} to={`/instance/${encodeURIComponent(uuid)}`} state={{ fromList: true }} />;
}
