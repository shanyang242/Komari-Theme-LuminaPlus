import { useLocation, useNavigate } from "react-router-dom";

// 只记录在当前列表的历史条目中，返回时恢复，新开列表仍用默认值。
export function useListState<T>(initial: T) {
  const { state, search, hash } = useLocation();
  const navigate = useNavigate();
  const value: T = state?.list ?? initial;

  function setValue(next: T) {
    void navigate({ search, hash }, {
      replace: true,
      preventScrollReset: true,
      state: { ...state, list: next },
    });
  }

  return [value, setValue] as const;
}
