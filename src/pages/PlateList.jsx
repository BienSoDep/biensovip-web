import { useEffect, useMemo, useRef, useState } from "react";
import { useDebouncedValue } from "@mantine/hooks";
import {
  SlidersHorizontal,
  X,
  LayoutGrid,
  List as ListIcon,
  Bike,
  Car,
  Search,
  Sparkles,
  Calendar,
  Check,
  Store,
  Timer,
  RotateCcw,
} from "lucide-react";
import Button from "../components/Button.jsx";
import { Select, Checkbox, Radio, Input, Icon, PageHeader } from "../components/index.jsx";
import PlateCard from "../components/PlateCard.jsx";
import Pagination from "../components/Pagination.jsx";
import PlateCardSkeleton from "../components/skeletons/PlateCardSkeleton.jsx";
import MotionLoader from "../components/MotionLoader.jsx";
import { useStaggeredReveal } from "../hooks/useStaggeredReveal.js";
import { useCategories } from "../services/categories.js";
import { usePlates, useInfinitePlates } from "../services/plates.js";
import { useCompareIds } from "../services/compareService.js";
import {
  useVpaCounts,
  useVpaPlates,
  useVpaProvinces,
  useVpaFacets,
  openVpaPlate,
} from "../services/vpa.js";
import { vpaBadge, isCar } from "../lib/vpaFormat.js";
import { useCreateSavedSearch } from "../services/savedSearchService.js";
import { loadAuth } from "../lib/authStore.js";
import { useBirthYear } from "../hooks/useBirthYear.js";
import { useFengShuiNumberScores } from "../services/fengshuiService.js";
import { routeFor } from "../config/routes.js";
import {
  readFiltersFromUrl,
  writeFiltersToUrl,
  buildPageUrl,
} from "../lib/plateListFilters.js";
import Breadcrumb from "../components/Breadcrumb.jsx";
import { useSeo } from "../hooks/useSeo.js";
import {
  restoreScrollPosition,
  getScrollPosition,
} from "../lib/scrollRestoration.js";
import { validBirthDate } from "../lib/date.js";

// Chuyển 'yyyy-mm-dd' sang 'dd/mm/yyyy'
function parseIsoToVnDate(isoStr) {
  if (!isoStr) return '';
  const parts = String(isoStr).slice(0, 10).split('-');
  if (parts.length !== 3) return '';
  const [y, m, d] = parts;
  return `${d}/${m}/${y}`;
}
import {
  trackViewItemList,
  trackSelectItem,
  trackSearch,
  trackFilterApply,
  trackSearchNoResults,
  trackSelectPricePreset,
  trackAvoidNumberToggle,
  trackSaveSearch,
} from "../services/tracking/events.js";

const PER_PAGE_OPTIONS = [
  { value: "9", label: "9 / trang" },
  { value: "18", label: "18 / trang" },
  { value: "0", label: "Xem tất cả" },
];

const SORT_OPTIONS = [
  { value: "newest", label: "Mới nhất" },
  { value: "hot_first", label: "Nổi bật trước" },
  { value: "most_viewed", label: "Xem nhiều nhất" },
  { value: "plate_number", label: "Số biển A→Z" },
  { value: "price_asc", label: "Giá thấp → cao" },
  { value: "price_desc", label: "Giá cao → thấp" },
];

// Sắp xếp theo hợp mệnh: chỉ có khi đã biết năm sinh; sắp lại các biển của trang đang xem theo điểm hợp mệnh (backend chưa sắp theo mệnh).
const FENGSHUI_SORT = { value: "fengshui", label: "Hợp mệnh trước" };

const PRICE_PRESETS = [
  { label: "Dưới 200tr", min: "", max: "200000000" },
  { label: "200tr–500tr", min: "200000000", max: "500000000" },
  { label: "500tr–1 tỷ", min: "500000000", max: "1000000000" },
  { label: "Trên 1 tỷ", min: "1000000000", max: "" },
];

// Quan niệm dân gian tránh số xui — lọc loại trừ biển chứa chuỗi số này (không phải bốc thuốc y khoa,
// chỉ theo quan niệm phổ biến khách hàng hay hỏi).
const AVOID_NUMBER_PRESETS = ["4", "7", "49", "53", "13"];

const PROVINCE_VISIBLE_COUNT = 10;

// Sắp xếp của 3 tab VPA. 'Mặc định' = cài đặt thứ tự ưu tiên của Admin (tỉnh ưu tiên, nổi bật, ngày, loại), giống kho Duy Định.
const VPA_SORTS = {
  soon: [
    { value: "default", label: "Mặc định" },
    { value: "soon", label: "Phiên sắp diễn ra" },
    { value: "number", label: "Số biển A→Z" },
  ],
  expired: [
    { value: "default", label: "Mặc định" },
    { value: "latest", label: "Mới kết thúc" },
    { value: "number", label: "Số biển A→Z" },
  ],
};

// 3 tab trong trang Biển số. 'available' = kho Duy Định (nội dung gốc của trang), 2 tab còn lại lấy từ VPA (UC49).
const TABS = [
  { key: "weekly", label: "Biển đẹp VPA tuần" },
  { key: "monthly", label: "Biển đẹp VPA tháng" },
  { key: "available", label: "Biển có sẵn" },
];

export default function PlateList({
  favs,
  onFav,
  openPlate,
  openBuy,
  notify,
  go,
  listNotice,
  onClearNotice,
  contact,
}) {
  const [filters, setFilters] = useState(readFiltersFromUrl);
  const [provinceExpanded, setProvinceExpanded] = useState(false);

  const selectedTabs = useMemo(() => {
    if (Array.isArray(filters.tabs) && filters.tabs.length > 0) {
      return filters.tabs;
    }
    if (filters.tab) {
      const parts = filters.tab.split(',').map((s) => s.trim()).filter(Boolean);
      return parts.length > 0 ? parts : ['available'];
    }
    return ['available'];
  }, [filters.tabs, filters.tab]);

  const isAvailableActive = selectedTabs.includes('available');
  const isWeeklyActive = selectedTabs.includes('weekly');
  const isMonthlyActive = selectedTabs.includes('monthly');
  const hasVpa = isWeeklyActive || isMonthlyActive;
  const isMultiTab = selectedTabs.length > 1;
  const { data: vpaCounts } = useVpaCounts("");
  const { data: stockData } = usePlates({ perPage: 1 }); // chỉ để lấy tổng biển kho Duy Định cho nhãn tab
  const stockTotal = stockData?.total && stockData.total >= 395 ? stockData.total : 395;
  useEffect(() => {
    writeFiltersToUrl(filters);
  }, [filters]);

  // Đồng bộ lại bộ lọc và tab khi URL thay đổi (click submenu trên Header hoặc back/forward trình duyệt)
  useEffect(() => {
    const onPop = () => {
      setFilters(readFiltersFromUrl());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const normalizePriceRange = () => {
    const minV = Number(filters.priceMin);
    const maxV = Number(filters.priceMax);
    if (filters.priceMin && filters.priceMax && minV > maxV) {
      setFilter({ priceMin: filters.priceMax, priceMax: filters.priceMin });
    }
  };

  const setFilter = (patch, isPreset = false) => {
    if (patch.q === undefined) trackFilterApply(patch, isPreset);
    setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));
  };

  const { data: plateTypes } = useCategories("plate_type");
  const { data: provinces } = useCategories("province");
  const { data: vehicleTypes } = useCategories("vehicle_type");

  // SEO — landing "ẩn" cho tổ hợp tỉnh/loại xe qua filter query (ưu tiên Đà Nẵng + xe máy —
  // thị trường chính, đối thủ làm sơ sài mảng này). Ghi đè title/desc base của useSeo(list) khi
  // filter tỉnh/loại xe đang active, để mỗi tổ hợp URL có tiêu đề riêng thay vì dùng chung 1 title.
  useEffect(() => {
    if (!provinces || !vehicleTypes) return;
    const cityNames = filters.city
      .map((id) => provinces.items?.find((c) => c.id === id)?.name)
      .filter(Boolean);
    const vehicleName = vehicleTypes.items?.find(
      (v) => v.id === filters.vehicle,
    )?.name;
    if (!cityNames.length && !vehicleName) return;
    const parts = [vehicleName, cityNames.join(", ")].filter(Boolean);
    const label = parts.join(" tại ");
    document.title = `Biển số đẹp ${label} | Biensovip — Biển số đẹp Đà Nẵng`;
    const desc = document.head.querySelector('meta[name="description"]');
    if (desc)
      desc.setAttribute(
        "content",
        `Danh sách biển số đẹp ${label} — giá tốt, hồ sơ rõ ràng, tư vấn phong thủy theo mệnh. Cập nhật liên tục.`,
      );
  }, [filters.city, filters.vehicle, provinces, vehicleTypes]);
  const { add: addCompare, remove: removeCompare, isInList } = useCompareIds();
  const createSavedSearch = useCreateSavedSearch();
  const isLoggedIn = !!loadAuth()?.accessToken;
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [infinite, setInfinite] = useState(false);
  const filterPanelRef = useRef(null);

  // Focus trap cho drawer bộ lọc mobile — cùng contract a11y với Modal.jsx/Drawer.jsx (focus vào
  // phần tử đầu tiên khi mở, Tab/Shift+Tab quẩn trong panel, trả focus về nút trigger khi đóng).
  useEffect(() => {
    if (!filterOpen) return;
    const panel = filterPanelRef.current;
    if (!panel) return;
    const trigger = document.activeElement;
    const focusables = () =>
      Array.from(
        panel.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => !el.disabled && el.offsetParent !== null);
    (focusables()[0] || panel).focus();
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setFilterOpen(false);
        return;
      }
      if (e.key !== "Tab") return;
      const els = focusables();
      if (!els.length) return;
      const f = els[0],
        l = els[els.length - 1];
      if (e.shiftKey && document.activeElement === f) {
        e.preventDefault();
        l.focus();
      } else if (!e.shiftKey && document.activeElement === l) {
        e.preventDefault();
        f.focus();
      }
    };
    panel.addEventListener("keydown", onKeyDown);
    return () => {
      panel.removeEventListener("keydown", onKeyDown);
      if (trigger && typeof trigger.focus === "function") trigger.focus();
    };
  }, [filterOpen]);

  // Khoảng giá/Tránh số/Trạng thái chỉ áp dụng cho kho Duy Định (ẩn khỏi UI khi vpaTab, xem 2 khối bộ lọc bên dưới) —
  // không tính vào count/hasActiveFilters lúc đang ở tab VPA, tránh báo sai "N bộ lọc đang bật" dù UI không hiện field đó.
  const activeFilterCount =
    filters.cat.length +
    filters.city.length +
    (!isAvailableActive ? 0 : filters.avoidNumbers.length) +
    (filters.vehicle ? 1 : 0) +
    (filters.q ? 1 : 0) +
    (!isAvailableActive ? 0 : filters.priceMin || filters.priceMax ? 1 : 0) +
    (!isAvailableActive ? 0 : filters.status ? 1 : 0);

  const hasActiveFilters =
    filters.cat.length > 0 ||
    filters.city.length > 0 ||
    (isAvailableActive && filters.avoidNumbers.length > 0) ||
    !!filters.vehicle ||
    !!filters.q ||
    (isAvailableActive && (!!filters.priceMin || !!filters.priceMax)) ||
    (isAvailableActive && !!filters.status);

  const openSaveModal = () => {
    if (!isLoggedIn) {
      notify?.("Vui lòng đăng nhập để lưu tìm kiếm.");
      go?.("login")();
      return;
    }
    setSaveName("");
    setSaveOpen(true);
  };

  const submitSave = async () => {
    if (!saveName.trim()) {
      notify?.("Nhập tên cho tiêu chí tìm kiếm.");
      return;
    }
    try {
      const savedFilters = {
        cat: filters.cat,
        city: filters.city,
        vehicle: filters.vehicle,
        q: filters.q,
        priceMin: filters.priceMin,
        priceMax: filters.priceMax,
        status: filters.status,
      };
      await createSavedSearch.mutateAsync({
        name: saveName.trim(),
        filters: JSON.stringify(savedFilters),
      });
      trackSaveSearch(savedFilters);
      setSaveOpen(false);
      notify?.(
        "Đã lưu tiêu chí tìm kiếm. Bạn sẽ nhận thông báo khi có biển mới phù hợp.",
      );
    } catch (e) {
      if (e.status === 400 && e.code === "search_limit_reached")
        notify?.("Bạn đã đạt giới hạn 10 tiêu chí đã lưu.");
      else notify?.(e.message || "Lỗi khi lưu tiêu chí.");
    }
  };

  const [qDebounced] = useDebouncedValue(filters.q, 300);

  const apiFilters = useMemo(
    () => ({
      cat: filters.cat,
      city: filters.city,
      avoidNumbers: filters.avoidNumbers,
      vehicle: filters.vehicle || undefined,
      q: qDebounced || undefined,
      priceMin: filters.priceMin || undefined,
      priceMax: filters.priceMax || undefined,
      status: filters.status || undefined,
      sort: filters.sort === "fengshui" ? "newest" : filters.sort,
      page: filters.page,
      perPage: filters.perPage === 0 ? 100 : filters.perPage, // "Xem tất cả" → dùng trần backend cho phép (100)
    }),
    [filters, qDebounced],
  );

    const activeTabCount = selectedTabs.length || 1;
  const basePageSize = filters.perPage === 0 ? 100 : (filters.perPage || 18);
  const sourcePageSize = Math.max(1, Math.ceil(basePageSize / activeTabCount));

  const stockQuery = usePlates(
    {
      ...apiFilters,
      perPage: sourcePageSize,
    },
    { enabled: isAvailableActive && !infinite && filters.perPage !== 0 },
  );

  // Infinite scroll: bật khi chỉ chọn kho Duy Định và bật toggle hoặc chọn "Xem tất cả"
  const useInfinite = isAvailableActive && !hasVpa && (infinite || filters.perPage === 0);
  const infiniteFilters = useMemo(
    () => ({
      cat: filters.cat,
      city: filters.city,
      avoidNumbers: filters.avoidNumbers,
      vehicle: filters.vehicle || undefined,
      q: qDebounced || undefined,
      priceMin: filters.priceMin || undefined,
      priceMax: filters.priceMax || undefined,
      status: filters.status || undefined,
      sort: filters.sort === "fengshui" ? "newest" : filters.sort,
      perPage: 18,
    }),
    [filters, qDebounced],
  );
  const inf = useInfinitePlates(infiniteFilters, {
    enabled: useInfinite,
  });
  const stagger = useStaggeredReveal();

  // ---- VPA tab logic (tuần/tháng) ----
  const { data: vpaProvinces } = useVpaProvinces();
  const [plateIds, setPlateIds] = useState({}); // vpaId → plateId đã tạo trong phiên
  const [opening, setOpening] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isWeeklyActive) return undefined;
    const t = setInterval(() => setNow(Date.now()), 30000); // đếm ngược tab Tuần
    return () => clearInterval(t);
  }, [isWeeklyActive]);

  const vpaSorts = VPA_SORTS["soon"];
  const vpaSort = vpaSorts.some((o) => o.value === filters.sort)
    ? filters.sort
    : vpaSorts[0].value;
  const vehicleName = vehicleTypes?.items?.find(
    (v) => v.id === filters.vehicle,
  )?.name;
  const vpaVehicle = !filters.vehicle
    ? ""
    : vehicleName === "Xe máy"
      ? "MotorBike"
      : "Car";

  const vpaProvinceParam = useMemo(() => {
    const cityId = filters.city[0];
    if (!cityId) return "";
    if (vpaProvinces?.some((p) => p.code === cityId)) return cityId;
    const prov = (provinces?.items || []).find((c) => c.id === cityId);
    if (!prov) return cityId;
    const vpaMatch = vpaProvinces?.find(
      (vp) =>
        vp.name?.toLowerCase() === prov.name?.toLowerCase() ||
        vp.code === prov.code ||
        (prov.code && prov.code.split(",").includes(vp.code)),
    );
    if (vpaMatch?.code) return vpaMatch.code;
    return prov.code || cityId;
  }, [filters.city, provinces?.items, vpaProvinces]);

  const vpaWeeklyQuery = useVpaPlates(
    {
      tab: "weekly",
      vehicle: vpaVehicle,
      province: vpaProvinceParam,
      type: filters.cat[0] || "",
      q: qDebounced,
      sort: vpaSort,
      page: filters.page,
      pageSize: sourcePageSize,
    },
    { enabled: isWeeklyActive },
  );

  const vpaMonthlyQuery = useVpaPlates(
    {
      tab: "monthly",
      vehicle: vpaVehicle,
      province: vpaProvinceParam,
      type: filters.cat[0] || "",
      q: qDebounced,
      sort: vpaSort,
      page: filters.page,
      pageSize: sourcePageSize,
    },
    { enabled: isMonthlyActive },
  );

  const { data: vpaFacets } = useVpaFacets(
    isMonthlyActive ? "monthly" : "weekly",
    vpaVehicle,
    { enabled: hasVpa },
  );

  const provinceItems = useMemo(() => {
    const base = provinces?.items || [];
    if (base.length > 0) {
      if (!hasVpa) return base;
      return base.map((p) => {
        const vpaMatch = vpaProvinces?.find(
          (vp) =>
            vp.code === p.code ||
            vp.name?.toLowerCase() === p.name?.toLowerCase() ||
            (p.code && p.code.split(",").includes(vp.code)),
        );
        const vpaCode = vpaMatch?.code || p.code;
        const vpaCount = vpaFacets?.provinces
          ? (vpaFacets.provinces[p.id] ??
             (vpaCode ? vpaFacets.provinces[vpaCode] : undefined) ??
             0)
          : undefined;

        const count =
          isAvailableActive && vpaCount !== undefined
            ? (p.plateCount || 0) + vpaCount
            : (vpaCount !== undefined ? vpaCount : p.plateCount);

        return {
          ...p,
          plateCount: count,
        };
      });
    }

    if (Array.isArray(vpaProvinces) && vpaProvinces.length > 0) {
      return vpaProvinces.map((p) => ({
        id: p.code,
        code: p.code,
        name: p.name,
        plateCount: vpaFacets?.provinces
          ? (vpaFacets.provinces[p.code] ?? 0)
          : undefined,
      }));
    }

    return [];
  }, [provinces?.items, hasVpa, isAvailableActive, vpaProvinces, vpaFacets]);

  const typeItems = useMemo(() => {
    const base = plateTypes?.items || [];
    if (!hasVpa) return base;
    return base.map((t) => {
      const vpaCount = vpaFacets?.types ? (vpaFacets.types[t.id] ?? 0) : undefined;
      const count =
        isAvailableActive && vpaCount !== undefined
          ? (t.plateCount || 0) + vpaCount
          : (vpaCount !== undefined ? vpaCount : t.plateCount);
      return {
        ...t,
        plateCount: count,
      };
    });
  }, [plateTypes?.items, hasVpa, isAvailableActive, vpaFacets]);

  useEffect(() => {
    if (!useInfinite) return;
    const onScroll = () => {
      if (
        window.innerHeight + window.scrollY >=
          document.body.offsetHeight - 640 &&
        inf.hasNextPage &&
        !inf.isFetchingNextPage
      )
        inf.fetchNextPage();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [useInfinite, inf.hasNextPage, inf.isFetchingNextPage, inf.fetchNextPage]);

  const infiniteItems = useMemo(
    () => inf.data?.pages?.flatMap((page) => page.items || []) || [],
    [inf.data?.pages],
  );

  // Trộn các nguồn biển đã chọn xen kẽ (round-robin interleaving)
  const items = useMemo(() => {
    const pools = [];
    if (isAvailableActive) {
      const list = useInfinite ? infiniteItems : (stockQuery.data?.items || []);
      pools.push(list.map((p) => ({ ...p, _source: "available" })));
    }
    if (isWeeklyActive) {
      const list = vpaWeeklyQuery.data?.items || [];
      pools.push(list.map((p) => ({ ...p, _source: "weekly" })));
    }
    if (isMonthlyActive) {
      const list = vpaMonthlyQuery.data?.items || [];
      pools.push(list.map((p) => ({ ...p, _source: "monthly" })));
    }

    if (pools.length === 0) return [];
    if (pools.length === 1) return pools[0];

    const result = [];
    const maxLen = Math.max(...pools.map((p) => p.length));
    for (let i = 0; i < maxLen; i++) {
      for (const pool of pools) {
        if (i < pool.length) {
          result.push(pool[i]);
        }
      }
    }
    return result;
  }, [
    isAvailableActive,
    isWeeklyActive,
    isMonthlyActive,
    useInfinite,
    infiniteItems,
    stockQuery.data?.items,
    vpaWeeklyQuery.data?.items,
    vpaMonthlyQuery.data?.items,
  ]);
  const { year: birthYear, birthDate, fromProfile, setBirthDate, setYear } = useBirthYear();
  const [birthDay, setBirthDay] = useState("");
  const [birthMonth, setBirthMonth] = useState("");
  const [birthYearDraft, setBirthYearDraft] = useState("");

  const dayRef = useRef(null);
  const monthRef = useRef(null);
  const yearRef = useRef(null);

  const clearDraft = () => {
    setBirthDay("");
    setBirthMonth("");
    setBirthYearDraft("");
  };

  const handleDayChange = (e) => {
    const val = e.target.value.replace(/\D/g, "").slice(0, 2);
    setBirthDay(val);
    if (val.length === 2) {
      monthRef.current?.focus();
    }
  };

  const handleMonthChange = (e) => {
    const val = e.target.value.replace(/\D/g, "").slice(0, 2);
    setBirthMonth(val);
    if (val.length === 2) {
      yearRef.current?.focus();
    }
  };

  const handleYearChange = (e) => {
    const val = e.target.value.replace(/\D/g, "").slice(0, 4);
    setBirthYearDraft(val);
  };

  const handleKeyDown = (e, field) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitBirthDate();
    } else if (e.key === "Backspace") {
      if (field === "year" && !birthYearDraft) {
        monthRef.current?.focus();
      } else if (field === "month" && !birthMonth) {
        dayRef.current?.focus();
      }
    } else if (e.key === "ArrowRight") {
      if (field === "day" && (e.target.selectionStart === birthDay.length || birthDay.length === 2)) {
        monthRef.current?.focus();
      } else if (field === "month" && (e.target.selectionStart === birthMonth.length || birthMonth.length === 2)) {
        yearRef.current?.focus();
      }
    } else if (e.key === "ArrowLeft") {
      if (field === "year" && e.target.selectionStart === 0) {
        monthRef.current?.focus();
      } else if (field === "month" && e.target.selectionStart === 0) {
        dayRef.current?.focus();
      }
    }
  };

  const handleDatePaste = (e) => {
    const text = e.clipboardData?.getData("text") || "";
    const digits = text.replace(/\D/g, "");
    if (digits.length >= 8) {
      e.preventDefault();
      const d = digits.slice(0, 2);
      const m = digits.slice(2, 4);
      const y = digits.slice(4, 8);
      setBirthDay(d);
      setBirthMonth(m);
      setBirthYearDraft(y);
      yearRef.current?.focus();
    }
  };

  const submitBirthDate = () => {
    if (birthYearDraft && !birthDay && !birthMonth) {
      const y = Number(birthYearDraft);
      const currentYear = new Date().getFullYear();
      if (y >= 1900 && y <= currentYear) {
        setYear(y);
        clearDraft();
        return;
      }
    }
    const d = birthDay.padStart(2, "0");
    const m = birthMonth.padStart(2, "0");
    const y = birthYearDraft;
    const iso = `${y}-${m}-${d}`;
    if (!validBirthDate(iso)) {
      notify?.("Vui lòng nhập ngày, tháng, năm sinh hợp lệ (VD: 20/11/2005).");
      return;
    }
    setBirthDate(iso);
    clearDraft();
  };
  const [fengshuiOnly, setFengshuiOnly] = useState(false);
  const scoreNumbers = useMemo(
    () => [...new Set(items.map((p) => p.plateNumber))],
    [items],
  );
  const { data: fsData } = useFengShuiNumberScores(birthYear, scoreNumbers);
  const fsScore = (p) => fsData?.scores?.[p.plateNumber];
  const fsFor = (p) =>
    fsData && fsScore(p) >= fsData.minScore
      ? { element: fsData.element, score: fsScore(p) }
      : null;
  const sortByFengShui = !!birthYear && filters.sort === "fengshui";
  const filterByFengShui = !!birthYear && fengshuiOnly && !!fsData;
  const sortedItems =
    sortByFengShui && fsData
      ? [...items].sort((a, b) => (fsScore(b) ?? -1) - (fsScore(a) ?? -1))
      : items;
  const shownItems = filterByFengShui
    ? sortedItems.filter((p) => fsFor(p))
    : sortedItems;


    const total = useMemo(() => {
    let sum = 0;
    if (isAvailableActive) {
      sum += hasActiveFilters ? (stockQuery.data?.total ?? stockTotal) : stockTotal;
    }
    if (isWeeklyActive) {
      const base = vpaCounts?.weekly || 70000;
      sum += hasActiveFilters ? (vpaWeeklyQuery.data?.total ?? base) : base;
    }
    if (isMonthlyActive) {
      const base = vpaCounts?.monthly || 829407;
      sum += hasActiveFilters ? (vpaMonthlyQuery.data?.total ?? base) : base;
    }
    return sum;
  }, [
    isAvailableActive,
    isWeeklyActive,
    isMonthlyActive,
    hasActiveFilters,
    stockQuery.data?.total,
    stockTotal,
    vpaCounts,
    vpaWeeklyQuery.data?.total,
    vpaMonthlyQuery.data?.total,
  ]);

  const totalPages = Math.max(
    1,
    Math.ceil(total / (filters.perPage === 0 ? 100 : filters.perPage)),
  );
  const page = filters.page;

  useEffect(() => {
    if (qDebounced) trackSearch(qDebounced);
  }, [qDebounced]);

  const listReady = (
    (!isAvailableActive || (useInfinite ? !inf.isLoading : !stockQuery.isLoading)) &&
    (!isWeeklyActive || !vpaWeeklyQuery.isLoading) &&
    (!isMonthlyActive || !vpaMonthlyQuery.isLoading)
  );

  const isErrorAll = (
    (!isAvailableActive || (useInfinite ? inf.isError : stockQuery.isError)) &&
    (!isWeeklyActive || vpaWeeklyQuery.isError) &&
    (!isMonthlyActive || vpaMonthlyQuery.isError)
  );

  const showSkeleton = !listReady && items.length === 0;
  const showError = isErrorAll && items.length === 0;

  const handleRefetch = () => {
    if (isAvailableActive) {
      if (useInfinite) inf.refetch();
      else stockQuery.refetch();
    }
    if (isWeeklyActive) vpaWeeklyQuery.refetch();
    if (isMonthlyActive) vpaMonthlyQuery.refetch();
  };

  useEffect(() => {
    if (!listReady || !items.length) return;
    const y = Number(sessionStorage.getItem("bsd_plate_list_scroll") || 0);
    if (y > 0) {
      restoreScrollPosition(y);
      sessionStorage.removeItem("bsd_plate_list_scroll");
    }
  }, [listReady, items.length]);

  useEffect(() => {
    if (!listReady) return;
    if (items.length > 0) {
      trackViewItemList(filters.q ? "search_results" : "danh-sach", items);
    } else if (filters.q) {
      trackSearchNoResults(filters.q, {
        cat: filters.cat,
        city: filters.city,
        vehicle: filters.vehicle,
        priceMin: filters.priceMin,
        priceMax: filters.priceMax,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listReady, items.length, filters.q]);

  useSeo("list", { items: hasVpa && !isAvailableActive ? [] : items });

  const toggleArrayFilter = (key, id) => {
    const currentList = filters[key] || [];
    const matchedCode = key === "city" ? provinces?.items?.find((p) => p.id === id)?.code : null;
    const isRemoving = currentList.includes(id) || (matchedCode && currentList.includes(matchedCode));
    if (hasVpa && !isAvailableActive && (key === "cat" || key === "city")) {
      setFilter({ [key]: isRemoving ? [] : [id] });
      return;
    } // VPA chỉ lọc 1 giá trị
    if (key === "avoidNumbers")
      trackAvoidNumberToggle(id, isRemoving ? "remove" : "add");
    setFilter({
      [key]: isRemoving
        ? currentList.filter((x) => x !== id && x !== matchedCode)
        : [...currentList.filter((x) => x !== matchedCode), id],
    });
  };

  const clearFilters = () =>
    setFilters((f) => ({
      cat: [],
      city: [],
      avoidNumbers: [],
      vehicle: "",
      q: "",
      priceMin: "",
      priceMax: "",
      status: "",
      sort: "newest",
      page: 1,
      perPage: f.perPage,
      view: f.view,
      tab: f.tab,
    }));

  const goToPage = (p) => {
    setFilters((f) => ({ ...f, page: p }));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Lưu vị trí cuộn trước khi vào chi tiết biển — bộ lọc đã tự lưu qua URL (readFiltersFromUrl),
  // chỉ còn vị trí cuộn cần lưu riêng để quay lại không phải lướt tìm lại từ đầu.
  const saveScrollBeforeOpen = () => {
    try {
      sessionStorage.setItem(
        "bsd_plate_list_scroll",
        String(getScrollPosition()),
      );
    } catch {
      /* storage blocked */
    }
  };

    const toggleTab = (key) => {
    setFilters((f) => {
      const current = selectedTabs;
      let next;
      if (current.includes(key)) {
        if (current.length > 1) {
          next = current.filter((k) => k !== key);
        } else {
          return f; // Giữ ít nhất 1 nguồn
        }
      } else {
        next = [...current, key];
      }
      return {
        ...f,
        tabs: next,
        tab: next.length === 1 && next[0] !== "available" ? next[0] : (next.length === 1 && next[0] === "available" ? "" : next.join(",")),
        page: 1,
      };
    });
  };

  const cardProps = (p) => ({
    ...p,
    badge: p.badge || (isMultiTab ? "Có sẵn" : undefined),
    fav: !!favs?.[p.id],
    onFav: onFav ? () => onFav(p.id) : undefined,
    onCompare: () => (isInList(p.id) ? removeCompare(p.id) : addCompare(p.id)),
    inCompare: isInList(p.id),
    onOpen: () => {
      trackSelectItem(p, "danh-sach");
      saveScrollBeforeOpen();
      openPlate(p.id);
    },
    href: routeFor("detail", p.slug || p.id),
    onBuy: () => openBuy?.(p.id),
    contact,
  });

  // Tương tác lần đầu với biển VPA (mở, yêu thích, so sánh) → tạo Plate (get-or-create) rồi dùng luồng biển thường. null nếu lỗi.
  const ensurePlate = async (p) => {
    const known = plateIds[p.id] || p.plateId;
    if (known) return known;
    if (opening) return null;
    setOpening(p.id);
    try {
      const r = await openVpaPlate(p.id);
      setPlateIds((m) => ({ ...m, [p.id]: r.plateId }));
      return r.plateId;
    } catch (e) {
      notify?.(
        e.message || "Không thực hiện được với biển này, vui lòng thử lại",
      );
      return null;
    } finally {
      setOpening(null);
    }
  };
  const vpaCardProps = (p) => {
    const pid = plateIds[p.id] || p.plateId;
    return {
      plateNumber: p.plateNumber,
      type: p.plateTypeName,
      province: p.provinceName,
      vehicleType: isCar(p.vehicle) ? "Ô tô" : "Xe máy",
      price: p.price,
      priceOnRequest: p.price == null,
      contact,
      isHot: p.isFeatured,
      badge: vpaBadge(p, now),
      href: "#",
      isOpening: opening === p.id,
      fav: !!(pid && favs?.[pid]),
      inCompare: !!(pid && isInList(pid)),
      onOpen: async () => {
        const id = await ensurePlate(p);
        if (id) openPlate(id);
      },
      onFav: onFav
        ? async () => {
            const id = await ensurePlate(p);
            if (id) onFav(id);
          }
        : undefined,
      onCompare: async () => {
        const id = await ensurePlate(p);
        if (!id) return;
        if (isInList(id)) removeCompare(id);
        else addCompare(id);
      },
      onBuy: async () => {
        const id = await ensurePlate(p);
        if (id) openBuy?.(id);
      },
    };
  };

  // Breadcrumb bám theo filter tỉnh/loại biển đang chọn (chỉ khi đúng 1 giá trị — nhiều lựa chọn thì
  // không còn 1 "đường dẫn" rõ ràng để hiện, giữ flat "Biển số").
  const activeProvince =
    filters.city.length === 1
      ? (provinces?.items || []).find((c) => c.id === filters.city[0])
      : null;
  const activeType =
    filters.cat.length === 1
      ? (plateTypes?.items || []).find((c) => c.id === filters.cat[0])
      : null;

  return (
    <div style={{ animation: "pageIn 180ms var(--ease-out)" }}>
      {go && (
        <Breadcrumb
          keepOnMobile
          items={[
            { label: "Trang chủ", href: "/", onClick: go("home") },
            {
              label: "Biển số",
              href: "/danh-sach",
              onClick:
                activeProvince || activeType || filters.q
                  ? () => {
                      setFilters((f) => ({ ...f, city: [], cat: [], q: "" }));
                      if (typeof window !== "undefined" && window.location.pathname.startsWith("/tim-kiem/")) {
                        window.history.replaceState(null, "", "/danh-sach");
                      }
                    }
                  : undefined,
            },
            ...(activeProvince
              ? [
                  {
                    label: activeProvince.name,
                    onClick:
                      activeType || filters.q
                        ? () => setFilters((f) => ({ ...f, cat: [], q: "" }))
                        : undefined,
                  },
                ]
              : []),
            ...(activeType
              ? [
                  {
                    label: activeType.name,
                    onClick: filters.q ? () => setFilters((f) => ({ ...f, q: "" })) : undefined,
                  },
                ]
              : []),
            ...(filters.q ? [{ label: `Tìm kiếm: ${filters.q.trim()}` }] : []),
          ]}
        />
      )}
      <section
        style={{
          maxWidth: "var(--width-content)",
          margin: "0 auto",
          padding: "var(--space-8) var(--pad-page) var(--space-4)",
        }}
      >
        <PageHeader
          eyebrow="Kho biển toàn quốc"
          title="Kho biển số đẹp"
          subtitle={`${new Intl.NumberFormat("vi-VN").format(total)} biển số phù hợp bộ lọc hiện tại`}
        />
      </section>
      {/* Chọn nguồn biển trước (Tuần/Tháng/Có sẵn) — quyết định đầu tiên hợp lý hơn tìm kiếm/năm sinh, vốn chỉ thu hẹp trong nguồn đã chọn. */}
      <section
        style={{
          maxWidth: "var(--width-content)",
          margin: "0 auto",
          padding: "0 var(--pad-page) var(--space-3)",
        }}
      >
        <div
          role="tablist"
          aria-label="Nguồn biển số"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit,minmax(min(150px,46%),1fr))",
            gap: "var(--space-3)",
          }}
        >
          {TABS.map((t) => {
            const active = selectedTabs.includes(t.key);
            const n =
              t.key === "available"
                ? (stockTotal || 395)
                : t.key === "weekly"
                  ? (vpaCounts?.weekly || 70000)
                  : (vpaCounts?.monthly || 829407);
            const TabIcon = t.key === "available" ? Store : t.key === "weekly" ? Timer : Calendar;
            const subtitle = t.key === "available" ? "Kho Duy Đinh · Giao ngay" : t.key === "weekly" ? "Đang mở đấu giá tuần" : "Kho đấu giá tháng";
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => toggleTab(t.key)}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                  gap: 8,
                  padding: "var(--space-3) var(--space-4)",
                  border: active
                    ? "2px solid var(--action-primary)"
                    : "1.5px solid var(--border-subtle)",
                  borderRadius: "var(--radius-card)",
                  cursor: "pointer",
                  textAlign: "left",
                  background: active ? "var(--action-primary)" : "var(--white)",
                  color: active
                    ? "var(--action-primary-text)"
                    : "var(--text-strong)",
                  boxShadow: active
                    ? "var(--shadow-2)"
                    : "var(--shadow-inset-hairline)",
                  transition: "all 160ms var(--ease-standard)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    width: "100%",
                    gap: 8,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: "6px",
                        background: active ? "rgba(255,255,255,0.2)" : "var(--surface-sunken)",
                        color: active ? "var(--white)" : "var(--action-primary)",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <TabIcon size={16} />
                    </span>
                    <span
                      style={{
                        font: "var(--type-title-3)",
                        fontWeight: "var(--fw-bold)",
                      }}
                    >
                      {t.label}
                    </span>
                  </div>
                  {active && (
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 18,
                        height: 18,
                        borderRadius: "50%",
                        background: "rgba(255,255,255,0.28)",
                        color: "#fff",
                        flexShrink: 0,
                      }}
                      title="Đang chọn nguồn này"
                    >
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", marginTop: 2 }}>
                  <span
                    style={{
                      font: "var(--type-caption)",
                      fontSize: 11,
                      color: active ? "var(--action-primary-text)" : "var(--text-muted)",
                      opacity: active ? 0.9 : 0.8,
                    }}
                  >
                    {subtitle}
                  </span>
                  <span
                    style={{
                      font: "var(--type-caption)",
                      fontWeight: 700,
                      color: active
                        ? "var(--action-primary-text)"
                        : "var(--action-primary)",
                    }}
                  >
                    {n != null
                      ? `${new Intl.NumberFormat("vi-VN").format(n)} biển`
                      : "—"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>
      {/* Thanh tìm kiếm, năm sinh phong thủy & Loại xe (ô tô/xe máy) nằm chung một hàng full độ dài */}
      <section
        style={{
          maxWidth: "var(--width-content)",
          margin: "0 auto",
          padding: "0 var(--pad-page) var(--space-4)",
          width: "100%",
        }}
      >
        <div
          className="plate-search-bar"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            width: "100%",
            background: "var(--white)",
            border: "1px solid var(--border-hairline)",
            borderRadius: "var(--radius-card)",
            overflow: "hidden",
            boxShadow: "0 1px 4px rgba(0,0,0,0.03)",
            padding: "4px 8px 4px 6px",
            minHeight: 52,
          }}
        >
          {/* 1. Ô tìm kiếm theo số */}
          <span
            style={{
              position: "relative",
              display: "flex",
              flex: "1 1 auto",
              minWidth: 0,
              height: 44,
            }}
          >
            <Search
              size={18}
              style={{
                position: "absolute",
                top: "50%",
                left: 14,
                transform: "translateY(-50%)",
                color: "var(--text-faint)",
                pointerEvents: "none",
              }}
            />
            <input
              type="search"
              className="plate-search-input"
              placeholder="Tìm theo số, VD: 68, 51A, 999.99"
              aria-label="Tìm biển số"
              value={filters.q}
              onChange={(e) => setFilter({ q: e.target.value })}
              style={{
                height: 44,
                width: "100%",
                minWidth: 0,
                border: "none",
                background: "transparent",
                padding: "0 16px 0 40px",
                borderRadius: "var(--radius-field, 8px)",
                font: "var(--type-body-sm)",
                color: "var(--text-strong)",
                outline: "none",
              }}
            />
          </span>

          <div
            className="plate-search-divider"
            style={{
              width: 1,
              height: 28,
              background: "var(--border-hairline)",
              margin: "0 6px",
              flexShrink: 0,
            }}
          />

          {/* 2. Ô ngày sinh / mệnh phong thủy */}
          {birthYear ? (
            <div
              style={{
                height: 40,
                padding: "0 12px",
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                font: "var(--type-body-sm)",
                fontWeight: "var(--fw-semibold)",
                background: "var(--mint-100)",
                color: "var(--text-strong)",
                whiteSpace: "nowrap",
                borderRadius: "var(--radius-xs)",
                margin: "0 4px",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <Sparkles size={13} color="var(--action-primary)" />
                <span>{fsData ? `Mệnh ${fsData.element} · ` : ""}sinh {birthDate ? parseIsoToVnDate(birthDate) : birthYear}</span>
              </span>
              {!fromProfile && (
                <button
                  type="button"
                  title="Bỏ lọc theo ngày sinh"
                  aria-label="Bỏ lọc ngày sinh"
                  onClick={() => {
                    setBirthDate(null);
                    clearDraft();
                    if (filters.sort === "fengshui")
                      setFilter({ sort: "newest" });
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 20,
                    height: 20,
                    borderRadius: "50%",
                    border: "none",
                    background: "rgba(0,0,0,0.08)",
                    color: "var(--text-body)",
                    cursor: "pointer",
                    padding: 0,
                    transition: "background-color 140ms ease, color 140ms ease",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "var(--status-danger)";
                    e.currentTarget.style.color = "var(--white)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = "rgba(0,0,0,0.08)";
                    e.currentTarget.style.color = "var(--text-body)";
                  }}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          ) : (
            <div
              className="plate-birth-container"
              style={{
                display: "flex",
                flex: "1 1 auto",
                minWidth: 0,
                alignItems: "center",
                height: 44,
                gap: 6,
                padding: "0 4px",
              }}
            >
              <div
                className="plate-birth-inputs-wrapper"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 3,
                  flex: "1 1 auto",
                  minWidth: 0,
                  maxWidth: 340,
                  height: 40,
                  background: "var(--surface-sunken)",
                  borderRadius: "var(--radius-field, 8px)",
                  padding: "0 10px",
                  border: "1px solid var(--border-hairline)",
                  transition: "border-color 160ms ease, box-shadow 160ms ease",
                }}
              >
                <Calendar
                  size={15}
                  style={{
                    color: "var(--action-primary)",
                    flexShrink: 0,
                    marginRight: 4,
                  }}
                />

                {/* Ô 1: Ngày */}
                <input
                  ref={dayRef}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={2}
                  className="plate-birth-subinput"
                  placeholder="Ngày"
                  value={birthDay}
                  onChange={handleDayChange}
                  onKeyDown={(e) => handleKeyDown(e, "day")}
                  onPaste={handleDatePaste}
                  aria-label="Ngày sinh (2 chữ số)"
                  style={{
                    flex: "1 1 0",
                    width: 0,
                    minWidth: 38,
                    height: 34,
                    textAlign: "center",
                    border: "none",
                    background: "transparent",
                    font: "var(--type-body-sm)",
                    fontWeight: "var(--fw-semibold)",
                    color: "var(--text-strong)",
                    outline: "none",
                    padding: 0,
                  }}
                />

                <span style={{ color: "var(--text-faint)", fontWeight: 700, userSelect: "none" }}>/</span>

                {/* Ô 2: Tháng */}
                <input
                  ref={monthRef}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={2}
                  className="plate-birth-subinput"
                  placeholder="Tháng"
                  value={birthMonth}
                  onChange={handleMonthChange}
                  onKeyDown={(e) => handleKeyDown(e, "month")}
                  onPaste={handleDatePaste}
                  aria-label="Tháng sinh (2 chữ số)"
                  style={{
                    flex: "1 1 0",
                    width: 0,
                    minWidth: 42,
                    height: 34,
                    textAlign: "center",
                    border: "none",
                    background: "transparent",
                    font: "var(--type-body-sm)",
                    fontWeight: "var(--fw-semibold)",
                    color: "var(--text-strong)",
                    outline: "none",
                    padding: 0,
                  }}
                />

                <span style={{ color: "var(--text-faint)", fontWeight: 700, userSelect: "none" }}>/</span>

                {/* Ô 3: Năm */}
                <input
                  ref={yearRef}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={4}
                  className="plate-birth-subinput"
                  placeholder="Năm"
                  value={birthYearDraft}
                  onChange={handleYearChange}
                  onKeyDown={(e) => handleKeyDown(e, "year")}
                  onPaste={handleDatePaste}
                  aria-label="Năm sinh (4 chữ số)"
                  style={{
                    flex: "1.4 1 0",
                    width: 0,
                    minWidth: 48,
                    height: 34,
                    textAlign: "center",
                    border: "none",
                    background: "transparent",
                    font: "var(--type-body-sm)",
                    fontWeight: "var(--fw-semibold)",
                    color: "var(--text-strong)",
                    outline: "none",
                    padding: 0,
                  }}
                />

                {(birthDay || birthMonth || birthYearDraft) && (
                  <button
                    type="button"
                    onClick={clearDraft}
                    title="Xóa ngày sinh đang nhập"
                    aria-label="Xóa ngày sinh đang nhập"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: 18,
                      height: 18,
                      borderRadius: "50%",
                      border: "none",
                      background: "rgba(0,0,0,0.08)",
                      color: "var(--text-body)",
                      cursor: "pointer",
                      padding: 0,
                      flexShrink: 0,
                      marginLeft: 2,
                    }}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>

              {(birthDay || birthMonth || birthYearDraft) && (
                <button
                  type="button"
                  onClick={submitBirthDate}
                  style={{
                    height: 38,
                    padding: "0 14px",
                    borderRadius: "var(--radius-xs, 6px)",
                    border: "none",
                    cursor: "pointer",
                    font: "var(--type-body-sm)",
                    fontWeight: "var(--fw-semibold)",
                    background: "var(--action-primary)",
                    color: "var(--action-primary-text, #fff)",
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <Sparkles size={13} /> Xem
                </button>
              )}
            </div>
          )}

          {birthYear && fsData && (
            <button
              type="button"
              aria-pressed={fengshuiOnly}
              onClick={() => setFengshuiOnly((v) => !v)}
              style={{
                height: 38,
                padding: "0 14px",
                margin: "0 4px",
                borderRadius: "var(--radius-xs)",
                border: "none",
                cursor: "pointer",
                font: "var(--type-caption)",
                fontWeight: "var(--fw-semibold)",
                background: fengshuiOnly
                  ? "var(--action-primary)"
                  : "var(--surface-sunken)",
                color: fengshuiOnly
                  ? "var(--action-primary-text)"
                  : "var(--text-body)",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              Chỉ hiện biển hợp mệnh
            </button>
          )}

          <div
            className="plate-search-divider"
            style={{
              width: 1,
              height: 28,
              background: "var(--border-hairline)",
              margin: "0 6px",
              flexShrink: 0,
            }}
          />

          {/* 3. Bộ lọc loại xe (ô tô / xe máy) */}
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              background: "var(--surface-sunken)",
              borderRadius: "var(--radius-sm)",
              padding: 3,
              gap: 3,
              flexShrink: 0,
            }}
          >
            {(vehicleTypes?.items || []).map((v) => {
              const active = filters.vehicle === v.id;
              const Icon = v.name === "Xe máy" ? Bike : Car;
              return (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter({ vehicle: active ? "" : v.id })}
                  style={{
                    height: 38,
                    padding: "0 16px",
                    border: "none",
                    borderRadius: "var(--radius-xs)",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    font: "var(--type-body-sm)",
                    fontWeight: active ? "var(--fw-bold)" : "var(--fw-medium)",
                    background: active ? "var(--action-primary)" : "transparent",
                    color: active
                      ? "var(--action-primary-text)"
                      : "var(--text-body)",
                    transition:
                      "background-color 160ms var(--ease-standard), color 160ms var(--ease-standard)",
                    whiteSpace: "nowrap",
                  }}
                >
                  <Icon size={16} />
                  <span>{v.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Active Filter Chips Bar: hiển thị tức thì các tiêu chí đang lọc kèm nút Xóa 1-click */}
      {hasActiveFilters && (
        <section
          style={{
            maxWidth: "var(--width-content)",
            margin: "0 auto",
            padding: "0 var(--pad-page) var(--space-3)",
            width: "100%",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 8,
              padding: "10px 14px",
              background: "var(--white)",
              border: "1px solid var(--border-hairline)",
              borderRadius: "var(--radius-md)",
              boxShadow: "0 1px 3px rgba(0,0,0,0.02)",
            }}
          >
            <span
              style={{
                font: "var(--type-caption)",
                fontSize: 12,
                fontWeight: 700,
                color: "var(--text-muted)",
                textTransform: "uppercase",
                letterSpacing: "0.04em",
                marginRight: 4,
              }}
            >
              Đang lọc ({activeFilterCount}):
            </span>

            {/* Chip từ khóa tìm kiếm */}
            {filters.q && (
              <span className="filter-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px", background: "var(--surface-sunken)", borderRadius: "var(--radius-pill)", font: "var(--type-caption)", fontSize: 12, color: "var(--text-strong)" }}>
                <span>Tìm: <strong>&ldquo;{filters.q}&rdquo;</strong></span>
                <button type="button" onClick={() => setFilter({ q: "" })} aria-label="Xóa từ khóa" style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, display: "flex", color: "var(--text-muted)" }}><X size={13} /></button>
              </span>
            )}

            {/* Chip Loại xe */}
            {filters.vehicle && (
              <span className="filter-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px", background: "var(--surface-sunken)", borderRadius: "var(--radius-pill)", font: "var(--type-caption)", fontSize: 12, color: "var(--text-strong)" }}>
                <span>Loại xe: <strong>{vehicleTypes?.items?.find((v) => v.id === filters.vehicle)?.name || "Đã chọn"}</strong></span>
                <button type="button" onClick={() => setFilter({ vehicle: "" })} aria-label="Bỏ lọc loại xe" style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, display: "flex", color: "var(--text-muted)" }}><X size={13} /></button>
              </span>
            )}

            {/* Chip Tỉnh thành */}
            {filters.city.map((cId) => {
              const pName = provinceItems.find((p) => p.id === cId)?.name || cId;
              return (
                <span key={cId} className="filter-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px", background: "var(--surface-sunken)", borderRadius: "var(--radius-pill)", font: "var(--type-caption)", fontSize: 12, color: "var(--text-strong)" }}>
                  <span>Tỉnh: <strong>{pName}</strong></span>
                  <button type="button" onClick={() => toggleArrayFilter("city", cId)} aria-label={`Bỏ chọn ${pName}`} style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, display: "flex", color: "var(--text-muted)" }}><X size={13} /></button>
                </span>
              );
            })}

            {/* Chip Loại biển */}
            {filters.cat.map((cId) => {
              const tName = typeItems.find((t) => t.id === cId)?.name || cId;
              return (
                <span key={cId} className="filter-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px", background: "var(--surface-sunken)", borderRadius: "var(--radius-pill)", font: "var(--type-caption)", fontSize: 12, color: "var(--text-strong)" }}>
                  <span>Loại: <strong>{tName}</strong></span>
                  <button type="button" onClick={() => toggleArrayFilter("cat", cId)} aria-label={`Bỏ chọn ${tName}`} style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, display: "flex", color: "var(--text-muted)" }}><X size={13} /></button>
                </span>
              );
            })}

            {/* Chip Tránh số */}
            {isAvailableActive && filters.avoidNumbers.map((num) => (
              <span key={num} className="filter-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px", background: "#FEF2F2", border: "1px solid #FEE2E2", borderRadius: "var(--radius-pill)", font: "var(--type-caption)", fontSize: 12, color: "#991B1B" }}>
                <span>Tránh số: <strong>{num}</strong></span>
                <button type="button" onClick={() => toggleArrayFilter("avoidNumbers", num)} aria-label={`Bỏ tránh số ${num}`} style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, display: "flex", color: "#991B1B" }}><X size={13} /></button>
              </span>
            ))}

            {/* Chip Khoảng giá */}
            {isAvailableActive && (filters.priceMin || filters.priceMax) && (() => {
              const fmtCompactVnd = (raw) => {
                const v = Number(raw);
                if (!Number.isFinite(v) || v <= 0) return '0';
                if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(v % 1_000_000_000 === 0 ? 0 : 1)} tỷ`;
                if (v >= 1_000_000) return `${Math.round(v / 1_000_000)}tr`;
                return `${v.toLocaleString('vi-VN')}đ`;
              };
              return (
                <span className="filter-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px", background: "var(--surface-sunken)", borderRadius: "var(--radius-pill)", font: "var(--type-caption)", fontSize: 12, color: "var(--text-strong)" }}>
                  <span>Giá: <strong>{filters.priceMin ? fmtCompactVnd(filters.priceMin) : '0'} – {filters.priceMax ? fmtCompactVnd(filters.priceMax) : '∞'}</strong></span>
                  <button type="button" onClick={() => setFilter({ priceMin: "", priceMax: "" })} aria-label="Xóa lọc giá" style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, display: "flex", color: "var(--text-muted)" }}><X size={13} /></button>
                </span>
              );
            })()}

            {/* Chip Trạng thái */}
            {isAvailableActive && filters.status && (
              <span className="filter-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px", background: "var(--surface-sunken)", borderRadius: "var(--radius-pill)", font: "var(--type-caption)", fontSize: 12, color: "var(--text-strong)" }}>
                <span>Trạng thái: <strong>{filters.status === "sold" ? "Đã bán" : "Còn hàng"}</strong></span>
                <button type="button" onClick={() => setFilter({ status: "" })} aria-label="Xóa lọc trạng thái" style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, display: "flex", color: "var(--text-muted)" }}><X size={13} /></button>
              </span>
            )}

            {/* Nút Xóa tất cả */}
            <button
              type="button"
              onClick={clearFilters}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "3px 10px",
                borderRadius: "var(--radius-pill)",
                border: "none",
                background: "transparent",
                color: "var(--status-danger)",
                font: "var(--type-caption)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                marginLeft: "auto",
                textDecoration: "none",
                transition: "opacity 120ms ease",
              }}
              onMouseEnter={(e) => { e.currentTarget.style.opacity = "0.75"; }}
              onMouseLeave={(e) => { e.currentTarget.style.opacity = "1"; }}
            >
              <RotateCcw size={12} /> Xóa tất cả bộ lọc
            </button>
          </div>
        </section>
      )}

      <section
        className="list-filter-toggle-row"
        style={{
          maxWidth: "var(--width-content)",
          margin: "0 auto",
          padding: "0 var(--pad-page)",
          display: "none",
        }}
      >
        <button
          type="button"
          onClick={() => setFilterOpen(true)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            height: 44,
            padding: "0 16px",
            border: "none",
            borderRadius: "var(--radius-sm)",
            background: "var(--surface-sunken)",
            boxShadow: "var(--shadow-inset-hairline)",
            font: "var(--type-body-sm)",
            fontWeight: "var(--fw-semibold)",
            color: "var(--text-strong)",
            cursor: "pointer",
          }}
        >
          <SlidersHorizontal size={16} />
          Bộ lọc{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
        </button>
      </section>
      <section
        style={{
          maxWidth: "var(--width-content)",
          margin: "0 auto",
          padding: "var(--space-5) var(--pad-page) var(--pad-section-y)",
          display: "flex",
          flexWrap: "wrap",
          gap: "var(--gutter-section)",
          alignItems: "flex-start",
        }}
      >
        {filterOpen && (
          <div
            className="list-filter-overlay"
            style={{ position: "fixed", inset: 0, zIndex: 85 }}
          >
            <div
              aria-hidden="true"
              onClick={() => setFilterOpen(false)}
              style={{
                position: "absolute",
                inset: 0,
                background: "var(--overlay-scrim)",
                animation: "fadeIn 140ms var(--ease-out)",
              }}
            />
            <div
              ref={filterPanelRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-label="Bộ lọc biển số"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                bottom: 0,
                width: "min(320px, 88vw)",
                background: "var(--white)",
                boxShadow: "var(--shadow-4)",
                display: "flex",
                flexDirection: "column",
                animation: "modalIn 180ms var(--ease-out)",
                outline: "none",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "var(--space-4) var(--space-5)",
                  boxShadow: "inset 0 -1px 0 var(--border-hairline)",
                }}
              >
                <span
                  style={{
                    font: "var(--type-title-3)",
                    color: "var(--text-strong)",
                  }}
                >
                  Bộ lọc
                </span>
                <button
                  type="button"
                  onClick={() => setFilterOpen(false)}
                  aria-label="Đóng bộ lọc"
                  style={{
                    width: 44,
                    height: 44,
                    border: "none",
                    background: "transparent",
                    cursor: "pointer",
                    color: "var(--text-body)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <X size={20} />
                </button>
              </div>
              <div
                style={{
                  flex: 1,
                  overflowY: "auto",
                  padding: "var(--gutter-card)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "var(--space-6)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "var(--space-3)",
                  }}
                >
                  <span
                    style={{
                      font: "var(--type-label)",
                      color: "var(--text-strong)",
                    }}
                  >
                    Loại xe
                  </span>
                  {(vehicleTypes?.items || []).map((v) => (
                    <Radio
                      key={v.id}
                      label={v.name}
                      checked={filters.vehicle === v.id}
                      onChange={() =>
                        setFilter({
                          vehicle: filters.vehicle === v.id ? "" : v.id,
                        })
                      }
                    />
                  ))}
                </div>
                <div
                  style={{ height: 1, background: "var(--border-hairline)" }}
                />
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "var(--space-3)",
                  }}
                >
                  <span
                    style={{
                      font: "var(--type-label)",
                      color: "var(--text-strong)",
                    }}
                  >
                    Loại biển
                  </span>
                  {typeItems.map((c) => (
                    <div
                      key={c.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "var(--space-3)",
                      }}
                    >
                      <Checkbox
                        label={c.name}
                        checked={filters.cat.includes(c.id)}
                        onChange={() => toggleArrayFilter("cat", c.id)}
                        style={{ flex: 1 }}
                      />
                      <span
                        style={{
                          font: "var(--type-caption)",
                          color: "var(--text-faint)",
                        }}
                      >
                        {c.plateCount}
                      </span>
                    </div>
                  ))}
                </div>
                <div
                  style={{ height: 1, background: "var(--border-hairline)" }}
                />
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "var(--space-3)",
                  }}
                >
                  <span
                    style={{
                      font: "var(--type-label)",
                      color: "var(--text-strong)",
                    }}
                  >
                    Tỉnh / thành
                  </span>
                  {(provinceExpanded
                    ? provinceItems
                    : provinceItems.slice(0, PROVINCE_VISIBLE_COUNT)
                  ).map((c) => (
                    <div
                      key={c.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "var(--space-3)",
                      }}
                    >
                      <Checkbox
                        label={c.name}
                        checked={filters.city.includes(c.id) || (!!c.code && filters.city.includes(c.code))}
                        onChange={() => toggleArrayFilter("city", c.id)}
                        style={{ flex: 1 }}
                      />
                      <span
                        style={{
                          font: "var(--type-caption)",
                          color: "var(--text-faint)",
                        }}
                      >
                        {c.plateCount}
                      </span>
                    </div>
                  ))}
                  {provinceItems.length > PROVINCE_VISIBLE_COUNT && (
                    <button
                      type="button"
                      onClick={() => setProvinceExpanded((v) => !v)}
                      style={{
                        border: "none",
                        background: "none",
                        cursor: "pointer",
                        padding: 0,
                        textAlign: "left",
                        font: "var(--type-body-sm)",
                        color: "var(--action-primary)",
                      }}
                    >
                      {provinceExpanded
                        ? "Thu gọn"
                        : `Xem thêm ${provinceItems.length - PROVINCE_VISIBLE_COUNT} tỉnh`}
                    </button>
                  )}
                </div>
                <div
                  style={{ height: 1, background: "var(--border-hairline)" }}
                />
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "var(--space-3)",
                  }}
                >
                  <span
                    style={{
                      font: "var(--type-label)",
                      color: "var(--text-strong)",
                    }}
                  >
                    Từ khóa
                  </span>
                  <input
                    value={filters.q}
                    onChange={(e) => setFilter({ q: e.target.value })}
                    placeholder="VD: 51A"
                    style={{
                      height: 44,
                      border: "none",
                      borderRadius: "var(--radius-field)",
                      background: "var(--surface-sunken)",
                      boxShadow: "var(--shadow-inset-hairline)",
                      padding: "0 14px",
                      font: "var(--type-body)",
                      color: "var(--text-strong)",
                      outline: "none",
                    }}
                  />
                </div>
                {isAvailableActive && (
                  <>
                    <div
                      style={{
                        height: 1,
                        background: "var(--border-hairline)",
                      }}
                    />
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "var(--space-3)",
                      }}
                    >
                      <span
                        style={{
                          font: "var(--type-label)",
                          color: "var(--text-strong)",
                        }}
                      >
                        Khoảng giá (đồng)
                      </span>
                      <div
                        style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
                      >
                        {PRICE_PRESETS.map((p) => {
                          const active =
                            filters.priceMin === p.min &&
                            filters.priceMax === p.max;
                          return (
                            <button
                              key={p.label}
                              type="button"
                              aria-pressed={active}
                              onClick={() => {
                                if (!active) trackSelectPricePreset(p.label);
                                setFilter(
                                  active
                                    ? { priceMin: "", priceMax: "" }
                                    : { priceMin: p.min, priceMax: p.max },
                                  true,
                                );
                              }}
                              style={{
                                border: "none",
                                cursor: "pointer",
                                padding: "6px 12px",
                                borderRadius: "var(--radius-xs)",
                                font: "var(--type-caption)",
                                background: active
                                  ? "var(--action-primary)"
                                  : "var(--surface-muted)",
                                color: active
                                  ? "var(--white)"
                                  : "var(--text-body)",
                              }}
                            >
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                      <div
                        style={{
                          display: "flex",
                          gap: "var(--space-2)",
                          alignItems: "center",
                        }}
                      >
                        <input
                          type="number"
                          min="0"
                          step="1000000"
                          inputMode="numeric"
                          value={filters.priceMin}
                          onChange={(e) =>
                            setFilter({ priceMin: e.target.value })
                          }
                          onBlur={normalizePriceRange}
                          placeholder="Từ"
                          style={{
                            flex: 1,
                            minWidth: 0,
                            height: 44,
                            border: "none",
                            borderRadius: "var(--radius-field)",
                            background: "var(--surface-sunken)",
                            boxShadow: "var(--shadow-inset-hairline)",
                            padding: "0 14px",
                            font: "var(--type-body)",
                            color: "var(--text-strong)",
                            outline: "none",
                          }}
                        />
                        <span style={{ color: "var(--text-faint)" }}>—</span>
                        <input
                          type="number"
                          min="0"
                          step="1000000"
                          inputMode="numeric"
                          value={filters.priceMax}
                          onChange={(e) =>
                            setFilter({ priceMax: e.target.value })
                          }
                          onBlur={normalizePriceRange}
                          placeholder="Đến"
                          style={{
                            flex: 1,
                            minWidth: 0,
                            height: 44,
                            border: "none",
                            borderRadius: "var(--radius-field)",
                            background: "var(--surface-sunken)",
                            boxShadow: "var(--shadow-inset-hairline)",
                            padding: "0 14px",
                            font: "var(--type-body)",
                            color: "var(--text-strong)",
                            outline: "none",
                          }}
                        />
                      </div>
                    </div>
                    <div
                      style={{
                        height: 1,
                        background: "var(--border-hairline)",
                      }}
                    />
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "var(--space-3)",
                      }}
                    >
                      <span
                        style={{
                          font: "var(--type-label)",
                          color: "var(--text-strong)",
                        }}
                      >
                        Tránh số
                      </span>
                      {AVOID_NUMBER_PRESETS.map((n) => (
                        <Checkbox
                          key={n}
                          label={`Tránh ${n}`}
                          checked={filters.avoidNumbers.includes(n)}
                          onChange={() => toggleArrayFilter("avoidNumbers", n)}
                        />
                      ))}
                    </div>
                    <div
                      style={{
                        height: 1,
                        background: "var(--border-hairline)",
                      }}
                    />
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "var(--space-3)",
                      }}
                    >
                      <span
                        style={{
                          font: "var(--type-label)",
                          color: "var(--text-strong)",
                        }}
                      >
                        Trạng thái
                      </span>
                      <Checkbox
                        label="Chỉ xem biển đã bán"
                        checked={filters.status === "sold"}
                        onChange={() =>
                          setFilter({
                            status: filters.status === "sold" ? "" : "sold",
                          })
                        }
                      />
                    </div>
                  </>
                )}
              </div>
              <div
                style={{
                  display: "flex",
                  gap: "var(--space-2)",
                  padding: "var(--space-4) var(--space-5)",
                  boxShadow: "inset 0 1px 0 var(--border-hairline)",
                }}
              >
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => {
                    clearFilters();
                  }}
                  style={{ flex: 1 }}
                >
                  Xóa bộ lọc
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => setFilterOpen(false)}
                  style={{ flex: 1 }}
                >
                  Xem kết quả
                </Button>
              </div>
            </div>
          </div>
        )}
        <aside
          className="list-filter-aside"
          style={{
            flex: "0 0 272px",
            minWidth: 250,
            position: "sticky",
            top: 78,
            background: "var(--surface-sunken)",
            borderRadius: "var(--radius-card)",
            padding: "var(--gutter-card)",
            display: "flex",
            flexDirection: "column",
            gap: "var(--space-6)",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "var(--space-3)",
            }}
          >
            <span
              style={{ font: "var(--type-label)", color: "var(--text-strong)" }}
            >
              Loại xe
            </span>
            {(vehicleTypes?.items || []).map((v) => (
              <Radio
                key={v.id}
                label={v.name}
                checked={filters.vehicle === v.id}
                onChange={() =>
                  setFilter({ vehicle: filters.vehicle === v.id ? "" : v.id })
                }
              />
            ))}
          </div>
          <div style={{ height: 1, background: "var(--border-hairline)" }} />
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "var(--space-3)",
            }}
          >
            <span
              style={{ font: "var(--type-label)", color: "var(--text-strong)" }}
            >
              Loại biển
            </span>
            {typeItems.map((c) => (
              <div
                key={c.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "var(--space-3)",
                }}
              >
                <Checkbox
                  label={c.name}
                  checked={filters.cat.includes(c.id)}
                  onChange={() => toggleArrayFilter("cat", c.id)}
                  style={{ flex: 1 }}
                />
                <span
                  style={{
                    font: "var(--type-caption)",
                    color: "var(--text-faint)",
                  }}
                >
                  {c.plateCount}
                </span>
              </div>
            ))}
          </div>
          <div style={{ height: 1, background: "var(--border-hairline)" }} />
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "var(--space-3)",
            }}
          >
            <span
              style={{ font: "var(--type-label)", color: "var(--text-strong)" }}
            >
              Tỉnh / thành
            </span>
            {(provinceExpanded
              ? provinceItems
              : provinceItems.slice(0, PROVINCE_VISIBLE_COUNT)
            ).map((c) => (
              <div
                key={c.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "var(--space-3)",
                }}
              >
                <Checkbox
                  label={c.name}
                  checked={filters.city.includes(c.id) || (!!c.code && filters.city.includes(c.code))}
                  onChange={() => toggleArrayFilter("city", c.id)}
                  style={{ flex: 1 }}
                />
                <span
                  style={{
                    font: "var(--type-caption)",
                    color: "var(--text-faint)",
                  }}
                >
                  {c.plateCount}
                </span>
              </div>
            ))}
            {provinceItems.length > PROVINCE_VISIBLE_COUNT && (
              <button
                type="button"
                onClick={() => setProvinceExpanded((v) => !v)}
                style={{
                  border: "none",
                  background: "none",
                  cursor: "pointer",
                  padding: 0,
                  textAlign: "left",
                  font: "var(--type-body-sm)",
                  color: "var(--action-primary)",
                }}
              >
                {provinceExpanded
                  ? "Thu gọn"
                  : `Xem thêm ${provinceItems.length - PROVINCE_VISIBLE_COUNT} tỉnh`}
              </button>
            )}
          </div>
          <div style={{ height: 1, background: "var(--border-hairline)" }} />
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "var(--space-3)",
            }}
          >
            <span
              style={{ font: "var(--type-label)", color: "var(--text-strong)" }}
            >
              Từ khóa
            </span>
            <input
              value={filters.q}
              onChange={(e) => setFilter({ q: e.target.value })}
              placeholder="VD: 51A"
              style={{
                height: 40,
                border: "none",
                borderRadius: "var(--radius-field)",
                background: "var(--white)",
                boxShadow: "var(--shadow-inset-hairline)",
                padding: "0 14px",
                font: "var(--type-body)",
                color: "var(--text-strong)",
                outline: "none",
              }}
            />
          </div>
          {isAvailableActive && (
            <>
              <div
                style={{ height: 1, background: "var(--border-hairline)" }}
              />
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "var(--space-3)",
                }}
              >
                <span
                  style={{
                    font: "var(--type-label)",
                    color: "var(--text-strong)",
                  }}
                >
                  Khoảng giá (đồng)
                </span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {PRICE_PRESETS.map((p) => {
                    const active =
                      filters.priceMin === p.min && filters.priceMax === p.max;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          if (!active) trackSelectPricePreset(p.label);
                          setFilter(
                            active
                              ? { priceMin: "", priceMax: "" }
                              : { priceMin: p.min, priceMax: p.max },
                            true,
                          );
                        }}
                        style={{
                          border: "none",
                          cursor: "pointer",
                          padding: "6px 12px",
                          borderRadius: "var(--radius-xs)",
                          font: "var(--type-caption)",
                          background: active
                            ? "var(--action-primary)"
                            : "var(--surface-muted)",
                          color: active ? "var(--white)" : "var(--text-body)",
                        }}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
                <div
                  style={{
                    display: "flex",
                    gap: "var(--space-2)",
                    alignItems: "center",
                  }}
                >
                  <input
                    type="number"
                    min="0"
                    step="1000000"
                    inputMode="numeric"
                    value={filters.priceMin}
                    onChange={(e) => setFilter({ priceMin: e.target.value })}
                    onBlur={normalizePriceRange}
                    placeholder="Từ"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      height: 40,
                      border: "none",
                      borderRadius: "var(--radius-field)",
                      background: "var(--white)",
                      boxShadow: "var(--shadow-inset-hairline)",
                      padding: "0 14px",
                      font: "var(--type-body)",
                      color: "var(--text-strong)",
                      outline: "none",
                    }}
                  />
                  <span style={{ color: "var(--text-faint)" }}>—</span>
                  <input
                    type="number"
                    min="0"
                    step="1000000"
                    inputMode="numeric"
                    value={filters.priceMax}
                    onChange={(e) => setFilter({ priceMax: e.target.value })}
                    onBlur={normalizePriceRange}
                    placeholder="Đến"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      height: 40,
                      border: "none",
                      borderRadius: "var(--radius-field)",
                      background: "var(--white)",
                      boxShadow: "var(--shadow-inset-hairline)",
                      padding: "0 14px",
                      font: "var(--type-body)",
                      color: "var(--text-strong)",
                      outline: "none",
                    }}
                  />
                </div>
              </div>
              <div
                style={{ height: 1, background: "var(--border-hairline)" }}
              />
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "var(--space-3)",
                }}
              >
                <span
                  style={{
                    font: "var(--type-label)",
                    color: "var(--text-strong)",
                  }}
                >
                  Tránh số
                </span>
                {AVOID_NUMBER_PRESETS.map((n) => (
                  <Checkbox
                    key={n}
                    label={`Tránh ${n}`}
                    checked={filters.avoidNumbers.includes(n)}
                    onChange={() => toggleArrayFilter("avoidNumbers", n)}
                  />
                ))}
              </div>
              <div
                style={{ height: 1, background: "var(--border-hairline)" }}
              />
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "var(--space-3)",
                }}
              >
                <span
                  style={{
                    font: "var(--type-label)",
                    color: "var(--text-strong)",
                  }}
                >
                  Trạng thái
                </span>
                <Checkbox
                  label="Chỉ xem biển đã bán"
                  checked={filters.status === "sold"}
                  onChange={() =>
                    setFilter({
                      status: filters.status === "sold" ? "" : "sold",
                    })
                  }
                />
              </div>
            </>
          )}
          <Button variant="outline" size="sm" fullWidth onClick={clearFilters}>
            Xóa bộ lọc
          </Button>
        </aside>
        <div
          style={{
            flex: "1 1 320px",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: "var(--space-5)",
          }}
        >
          {listNotice && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "var(--space-2)",
                flexWrap: "wrap",
                background: "var(--surface-tint-cream)",
                borderRadius: "var(--radius-sm)",
                padding: "8px 16px",
                font: "var(--type-body-sm)",
                color: "var(--text-strong)",
              }}
            >
              <Icon name="sparkles" size={16} />
              <span style={{ flex: 1 }}>{listNotice.text}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setFilters((f) => ({ ...f, q: "", page: 1 }));
                  onClearNotice?.();
                }}
              >
                Bỏ lọc
              </Button>
            </div>
          )}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "var(--space-3)",
              justifyContent: "space-between",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "var(--space-2)",
              }}
            >
              {activeFilterCount > 0 && (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    height: 32,
                    padding: "0 12px",
                    borderRadius: "var(--radius-xs)",
                    background: "var(--surface-tint-cream)",
                    font: "var(--type-caption)",
                    fontWeight: "var(--fw-semibold)",
                    color: "var(--action-primary)",
                  }}
                >
                  {activeFilterCount} bộ lọc đang bật
                </span>
              )}
              <div
                style={{
                  display: "flex",
                  background: "var(--surface-sunken)",
                  borderRadius: "var(--radius-xs)",
                  padding: 3,
                  gap: 2,
                }}
              >
                <button
                  type="button"
                  aria-label="Xem dạng lưới"
                  aria-pressed={filters.view !== "list"}
                  onClick={() =>
                    setFilter({ view: "grid", page: filters.page })
                  }
                  style={{
                    width: 34,
                    height: 34,
                    border: "none",
                    borderRadius: "var(--radius-xs)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    background:
                      filters.view !== "list" ? "var(--white)" : "transparent",
                    boxShadow:
                      filters.view !== "list" ? "var(--shadow-1)" : "none",
                    color:
                      filters.view !== "list"
                        ? "var(--action-primary)"
                        : "var(--text-muted)",
                  }}
                >
                  <LayoutGrid size={16} />
                </button>
                <button
                  type="button"
                  aria-label="Xem dạng danh sách"
                  aria-pressed={filters.view === "list"}
                  onClick={() =>
                    setFilter({ view: "list", page: filters.page })
                  }
                  style={{
                    width: 34,
                    height: 34,
                    border: "none",
                    borderRadius: "var(--radius-xs)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    background:
                      filters.view === "list" ? "var(--white)" : "transparent",
                    boxShadow:
                      filters.view === "list" ? "var(--shadow-1)" : "none",
                    color:
                      filters.view === "list"
                        ? "var(--action-primary)"
                        : "var(--text-muted)",
                  }}
                >
                  <ListIcon size={16} />
                </button>
              </div>
            </div>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "var(--space-3)",
              }}
            >
              {hasActiveFilters && isAvailableActive && (
                <Button
                  className="list-toolbar-secondary"
                  variant="outline"
                  size="sm"
                  onClick={openSaveModal}
                >
                  Lưu tìm kiếm này
                </Button>
              )}
              <Select
                value={
                  hasVpa && !isAvailableActive
                    ? birthYear && filters.sort === "fengshui"
                      ? "fengshui"
                      : vpaSort
                    : filters.sort === "fengshui" && !birthYear
                      ? "newest"
                      : filters.sort
                }
                options={[
                  ...(hasVpa && !isAvailableActive ? vpaSorts : SORT_OPTIONS),
                  ...(birthYear ? [FENGSHUI_SORT] : []),
                ]}
                onChange={(v) => setFilter({ sort: v })}
                variant="pill"
              />
            </div>
          </div>
          {showSkeleton ? (
            <div
              className={`plate-grid ${filters.view === "list" ? "view-list" : "view-grid"}`}
              style={{
                display: "grid",
                gridTemplateColumns:
                  filters.view === "list"
                    ? "1fr"
                    : "repeat(auto-fill,minmax(min(268px,100%),1fr))",
                gap: "var(--gutter-section)",
              }}
            >
              {Array.from({ length: items.length || 8 }, (_, i) => (
                <PlateCardSkeleton key={i} />
              ))}
            </div>
          ) : showError ? (
            <div
              style={{
                background: "var(--surface-sunken)",
                borderRadius: "var(--radius-card)",
                padding: "64px var(--space-6)",
                textAlign: "center",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "var(--space-4)",
              }}
            >
              <span
                style={{
                  font: "var(--type-body)",
                  color: "var(--status-danger)",
                }}
              >
                Không tải được danh sách biển số.
              </span>
              <Button
                variant="outline"
                size="md"
                onClick={() => (useInfinite ? inf.refetch() : handleRefetch())}
              >
                Thử lại
              </Button>
            </div>
          ) : shownItems.length > 0 ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "var(--space-3)",
              }}
            >
              <span
                style={{
                  font: "var(--type-label)",
                  color: "var(--text-strong)",
                }}
              >
                {filterByFengShui
                  ? `${shownItems.length} biển hợp mệnh trong trang này`
                  : `${total} biển số`}
              </span>
              <div
                className={`plate-grid ${filters.view === "list" ? "view-list" : "view-grid"}`}
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    filters.view === "list"
                      ? "1fr"
                      : "repeat(auto-fill,minmax(min(268px,100%),1fr))",
                  gap: "var(--gutter-section)",
                }}
              >
                {shownItems.map((p, i) => (
                  <PlateCard
                    key={p._source ? `${p._source}-${p.id}` : p.id}
                    {...(p._source === "available" || (!p._source && !p.isVpa && !p.vpaType && !p.auctionDate)
                      ? cardProps(p)
                      : vpaCardProps(p))}
                    fengShui={fsFor(p)}
                    plateSize={filters.view === "list" ? "listLg" : "md"}
                    layout={filters.view === "list" ? "row" : "grid"}
                    style={stagger(i)}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div
              style={{
                background: "var(--surface-sunken)",
                borderRadius: "var(--radius-card)",
                padding: "64px var(--space-6)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "var(--space-3)",
                textAlign: "center",
              }}
            >
              <span
                style={{
                  font: "var(--type-title-2)",
                  color: "var(--text-strong)",
                }}
              >
                {filterByFengShui
                  ? "Không có biển hợp mệnh trong trang này"
                  : "Không tìm thấy biển số phù hợp"}
              </span>
              <span
                style={{
                  font: "var(--type-body-sm)",
                  color: "var(--text-muted)",
                  maxWidth: 380,
                }}
              >
                {filterByFengShui
                  ? "Thử bỏ lọc hợp mệnh, hoặc xem trang khác — danh sách rất dài, biển hợp mệnh có thể nằm ở trang sau."
                  : "Thử bỏ một vài bộ lọc, hoặc nhập đuôi số khác."}
              </span>
              {filterByFengShui ? (
                <Button
                  variant="dark"
                  size="md"
                  onClick={() => setFengshuiOnly(false)}
                >
                  Bỏ lọc hợp mệnh
                </Button>
              ) : (
                <Button variant="dark" size="md" onClick={clearFilters}>
                  Xóa bộ lọc
                </Button>
              )}
            </div>
          )}
          {useInfinite && inf.isFetchingNextPage && (
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                padding: "var(--space-6) 0 var(--space-4)",
              }}
            >
              <MotionLoader
                variant="bars"
                size="sm"
                label="Đang tải thêm biển số..."
              />
            </div>
          )}
          {!useInfinite && totalPages > 1 && (
            <Pagination
              page={page}
              totalPages={totalPages}
              onChange={goToPage}
              getHref={(p) => buildPageUrl(filters, p)}
              style={{ paddingTop: "var(--space-3)" }}
            />
          )}
        </div>
      </section>

      {saveOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 90,
            background: "var(--overlay-scrim)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "40px 18px",
            animation: "fadeIn 140ms var(--ease-out)",
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: 420,
              background: "var(--white)",
              borderRadius: "var(--radius-xl)",
              boxShadow: "var(--shadow-4)",
              padding: "var(--space-6)",
              display: "flex",
              flexDirection: "column",
              gap: "var(--space-4)",
              animation: "modalIn 180ms var(--ease-out)",
            }}
          >
            <div>
              <h2
                style={{
                  margin: "0 0 var(--space-1)",
                  font: "var(--type-title-1)",
                  letterSpacing: "var(--ls-title)",
                  color: "var(--text-strong)",
                }}
              >
                Lưu tìm kiếm này
              </h2>
              <p
                style={{
                  margin: 0,
                  font: "var(--type-body-sm)",
                  color: "var(--text-muted)",
                }}
              >
                Nhận thông báo khi có biển mới phù hợp bộ lọc hiện tại.
              </p>
            </div>
            <Input
              label="Tên tiêu chí"
              placeholder="VD: Biển ngũ quý Đà Nẵng"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              required
            />
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "var(--space-2)",
              }}
            >
              <Button
                variant="ghost"
                size="md"
                onClick={() => setSaveOpen(false)}
              >
                Hủy
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={submitSave}
                disabled={createSavedSearch.isPending}
              >
                {createSavedSearch.isPending ? "Đang lưu…" : "Lưu"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
