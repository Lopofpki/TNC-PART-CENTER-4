
/* =========================================================
   TNC PART MASTER
   Database:
   - tnc_parts
   - tnc_processes
   - tnc_qr_codes

   Requires:
   - Assets/js/supabase.js
   - window.TNC.db
========================================================= */

(() => {
    "use strict";

    const db = window.TNC?.db;

    if (!db) {
        alert("ไม่พบ Supabase Client กรุณาตรวจสอบ Assets/js/supabase.js");
        return;
    }

    const $ = id => document.getElementById(id);

    const PAGE_SIZE = 10;

    let parts = [];
    let processes = [];
    let qrCodes = [];

    let filteredParts = [];
    let currentPage = 1;
    let selectedPart = null;
    let loading = false;

    /* =====================================================
       UTILITIES
    ===================================================== */

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        })[char]);
    }

    function notify(message) {
        alert(message);
    }

    function setButtonLoading(button, state, text = "กำลังบันทึก...") {
        if (!button) return;

        if (state) {
            button.dataset.oldText = button.textContent;
            button.disabled = true;
            button.textContent = text;
        } else {
            button.disabled = false;
            button.textContent = button.dataset.oldText || button.textContent;
        }
    }

    function showModal(id) {
        $(id)?.classList.add("show");
    }

    function hideModal(id) {
        $(id)?.classList.remove("show");
    }

    function getPartProcesses(partId) {
        return processes
            .filter(p => Number(p.part_id) === Number(partId))
            .sort((a, b) => Number(a.process_order) - Number(b.process_order));
    }

    function getProcessQRCount(processId) {
        return qrCodes.filter(q =>
            Number(q.process_id) === Number(processId) && q.active
        ).length;
    }

    function getPartQRCount(partId) {
        const processIds = getPartProcesses(partId).map(p => Number(p.id));

        return qrCodes.filter(q =>
            processIds.includes(Number(q.process_id)) && q.active
        ).length;
    }

    function getPartQRTotal(partId) {
        const processIds = getPartProcesses(partId).map(p => Number(p.id));

        return qrCodes.filter(q =>
            processIds.includes(Number(q.process_id))
        ).length;
    }

    function getPartById(id) {
        return parts.find(p => Number(p.id) === Number(id));
    }

    function getProcessById(id) {
        return processes.find(p => Number(p.id) === Number(id));
    }

    /* =====================================================
       FETCH ALL ROWS
       ป้องกันข้อมูลเกิน 1,000 แถว
    ===================================================== */

    async function fetchAll(table, columns, orderColumn) {
        const result = [];
        const limit = 1000;
        let start = 0;

        while (true) {
            const { data, error } = await db
                .from(table)
                .select(columns)
                .order(orderColumn, { ascending: true })
                .range(start, start + limit - 1);

            if (error) throw error;

            result.push(...(data || []));

            if (!data || data.length < limit) break;

            start += limit;
        }

        return result;
    }

    /* =====================================================
       LOAD DATABASE
    ===================================================== */

    async function loadData() {
        if (loading) return;

        loading = true;

        $("partsTable").innerHTML = `
            <tr>
                <td colspan="7" class="loading">กำลังโหลดข้อมูล...</td>
            </tr>
        `;

        try {
            const [partData, processData, qrData] = await Promise.all([
                fetchAll(
                    "tnc_parts",
                    "id,customer,part_no,part_name,sort_order,active,created_at,updated_at",
                    "sort_order"
                ),

                fetchAll(
                    "tnc_processes",
                    "id,part_id,process_order,process_name,active,created_at,updated_at",
                    "process_order"
                ),

                fetchAll(
                    "tnc_qr_codes",
                    "id,process_id,qr_type,qr_token,active,created_at",
                    "id"
                )
            ]);

            parts = partData || [];
            processes = processData || [];
            qrCodes = qrData || [];

            updateStatistics();
            applySearch();

            if (selectedPart) {
                const updatedPart = getPartById(selectedPart.id);

                if (updatedPart) {
                    selectedPart = updatedPart;
                    renderDetail();
                } else {
                    closeDetail();
                }
            }

        } catch (error) {
            console.error("PART MASTER LOAD ERROR:", error);

            $("partsTable").innerHTML = `
                <tr>
                    <td colspan="7" style="color:#dc2626;text-align:center;padding:25px">
                        โหลดข้อมูลไม่สำเร็จ: ${escapeHTML(error.message)}
                    </td>
                </tr>
            `;

            notify("โหลดข้อมูลไม่สำเร็จ\n" + error.message);

        } finally {
            loading = false;
        }
    }

    /* =====================================================
       STATISTICS
    ===================================================== */

    function updateStatistics() {
        const activeParts = parts.filter(p => p.active);
        const activeProcesses = processes.filter(p => p.active);
        const activeQR = qrCodes.filter(q => q.active);

        $("statParts").textContent = activeParts.length;
        $("statProcesses").textContent = activeProcesses.length;
        $("statQR").textContent = activeQR.length;
    }

    /* =====================================================
       SEARCH
    ===================================================== */

    function applySearch() {
        const keyword = $("searchInput").value
            .trim()
            .toLowerCase();

        filteredParts = parts.filter(part => {
            const text = [
                part.customer,
                part.part_no,
                part.part_name
            ].join(" ").toLowerCase();

            return text.includes(keyword);
        });

        currentPage = 1;
        renderPartsTable();
    }

    /* =====================================================
       PART TABLE
    ===================================================== */

    function renderPartsTable() {
        const tbody = $("partsTable");

        const total = filteredParts.length;
        const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

        if (currentPage > totalPages) {
            currentPage = totalPages;
        }

        const start = (currentPage - 1) * PAGE_SIZE;
        const pageItems = filteredParts.slice(start, start + PAGE_SIZE);

        if (!pageItems.length) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="7" style="text-align:center;padding:30px;color:var(--muted)">
                        ไม่พบข้อมูล PART
                    </td>
                </tr>
            `;
        } else {
            tbody.innerHTML = pageItems.map((part, index) => {
                const partProcesses = getPartProcesses(part.id);

                const activeProcessCount =
                    partProcesses.filter(p => p.active).length;

                const qrCount = getPartQRCount(part.id);
                const number = start + index + 1;

                return `
                    <tr style="${part.active ? "" : "opacity:.55"}">
                        <td>${number}</td>

                        <td>
                            <strong>${escapeHTML(part.customer)}</strong>
                        </td>

                        <td>
                            <strong>${escapeHTML(part.part_no)}</strong>
                            ${part.active
                                ? ""
                                : '<div><small style="color:#dc2626">ปิดใช้งาน</small></div>'}
                        </td>

                        <td>${escapeHTML(part.part_name)}</td>

                        <td>
                            <strong>${activeProcessCount}</strong>
                            <small style="color:var(--muted)">
                                / ${partProcesses.length} รายการ
                            </small>
                        </td>

                        <td>
                            <strong>${qrCount}</strong>
                            <small style="color:var(--muted)">QR</small>
                        </td>

                        <td>
                            <div class="actions">
                                <button class="btn btn-primary"
                                    data-action="detail"
                                    data-id="${part.id}">
                                    ดูงาน
                                </button>

                                <button class="btn btn-secondary"
                                    data-action="edit-part"
                                    data-id="${part.id}">
                                    แก้ไข
                                </button>

                                <button class="btn ${part.active ? "btn-outline" : "btn-primary"}"
                                    data-action="toggle-part"
                                    data-id="${part.id}">
                                    ${part.active ? "ปิดใช้งาน" : "เปิดใช้งาน"}
                                </button>
                            </div>
                        </td>
                    </tr>
                `;
            }).join("");
        }

        $("pageInfo").textContent =
            `หน้า ${currentPage} / ${totalPages} (${total} PART)`;

        $("prevBtn").disabled = currentPage <= 1;
        $("nextBtn").disabled = currentPage >= totalPages;
    }

    /* =====================================================
       PART DETAIL
    ===================================================== */

    function openDetail(partId) {
        const part = getPartById(partId);

        if (!part) return;

        selectedPart = part;

        $("detailPanel").classList.add("show");

        $("detailTitle").textContent = part.part_no;

        $("detailSubtitle").textContent =
            `${part.customer} · ${part.part_name}`;

        renderDetail();

        $("detailPanel").scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    function closeDetail() {
        selectedPart = null;
        $("detailPanel").classList.remove("show");
        $("processList").innerHTML = "";
    }

    function renderDetail() {
        if (!selectedPart) return;

        const part = getPartById(selectedPart.id);

        if (!part) return;

        selectedPart = part;

        $("detailTitle").textContent = part.part_no;

        $("detailSubtitle").textContent =
            `${part.customer} · ${part.part_name}`;

        const list = getPartProcesses(part.id);

        if (!list.length) {
            $("processList").innerHTML = `
                <div style="text-align:center;padding:25px;color:var(--muted)">
                    ยังไม่มี PROCESS ใน PART นี้
                </div>
            `;
            return;
        }

        $("processList").innerHTML = list.map(process => {
            const count = getProcessQRCount(process.id);

            return `
                <div class="process-row"
                    style="${process.active ? "" : "opacity:.55"}">

                    <div class="process-number">
                        ${process.process_order}
                    </div>

                    <div class="process-info">
                        <strong>${escapeHTML(process.process_name)}</strong>

                        <small>
                            ${count} / 3 QR ที่เปิดใช้งาน
                            ${process.active ? "" : " · ปิดใช้งาน"}
                        </small>
                    </div>

                    <div class="actions">
                        <button class="btn btn-secondary"
                            data-action="edit-process"
                            data-id="${process.id}">
                            แก้ไข
                        </button>

                        <button class="btn btn-outline"
                            data-action="toggle-process"
                            data-id="${process.id}">
                            ${process.active ? "ปิด" : "เปิด"}
                        </button>
                    </div>
                </div>
            `;
        }).join("");
    }

    /* =====================================================
       ADD PART
    ===================================================== */

    function openAddPart() {
        $("partForm").reset();

        $("partId").value = "";
        $("partModalTitle").textContent = "เพิ่ม PART";
        $("savePartBtn").textContent = "บันทึก PART";

        showModal("partModal");
    }

    /* =====================================================
       EDIT PART
    ===================================================== */

    function openEditPart(id) {
        const part = getPartById(id);

        if (!part) return;

        $("partId").value = part.id;
        $("customerInput").value = part.customer || "";
        $("partNoInput").value = part.part_no || "";
        $("partNameInput").value = part.part_name || "";

        $("partModalTitle").textContent = "แก้ไข PART";
        $("savePartBtn").textContent = "บันทึกการแก้ไข";

        showModal("partModal");
    }

    /* =====================================================
       SAVE PART
    ===================================================== */

    async function savePart(event) {
        event.preventDefault();

        const button = $("savePartBtn");

        const id = $("partId").value;

        const payload = {
            customer: $("customerInput").value.trim(),
            part_no: $("partNoInput").value.trim(),
            part_name: $("partNameInput").value.trim()
        };

        if (!payload.customer || !payload.part_no || !payload.part_name) {
            notify("กรุณากรอกข้อมูลให้ครบทุกช่อง");
            return;
        }

        setButtonLoading(button, true);

        try {
            let result;

            if (id) {
                result = await db
                    .from("tnc_parts")
                    .update(payload)
                    .eq("id", id);
            } else {
                const maxOrder = parts.reduce(
                    (max, p) => Math.max(max, Number(p.sort_order) || 0),
                    0
                );

                payload.sort_order = maxOrder + 1;
                payload.active = true;

                result = await db
                    .from("tnc_parts")
                    .insert(payload);
            }

            if (result.error) throw result.error;

            hideModal("partModal");

            await loadData();

            notify(id
                ? "แก้ไข PART เรียบร้อย"
                : "เพิ่ม PART เรียบร้อย");

        } catch (error) {
            console.error(error);

            if (error.code === "23505") {
                notify("มี CUSTOMER และ PART NO นี้อยู่ในระบบแล้ว");
            } else {
                notify("บันทึก PART ไม่สำเร็จ\n" + error.message);
            }

        } finally {
            setButtonLoading(button, false);
        }
    }

    /* =====================================================
       ADD PROCESS
    ===================================================== */

    function openAddProcess() {
        if (!selectedPart) {
            notify("กรุณาเลือก PART ก่อน");
            return;
        }

        const list = getPartProcesses(selectedPart.id);

        const maxOrder = list.reduce(
            (max, p) => Math.max(max, Number(p.process_order) || 0),
            0
        );

        $("processForm").reset();

        $("processId").value = "";
        $("processNoInput").value = maxOrder + 1;

        $("processModalTitle").textContent = "เพิ่ม PROCESS";
        $("saveProcessBtn").textContent = "บันทึก PROCESS";

        showModal("processModal");
    }

    /* =====================================================
       EDIT PROCESS
    ===================================================== */

    function openEditProcess(id) {
        const process = getProcessById(id);

        if (!process) return;

        $("processId").value = process.id;
        $("processNoInput").value = process.process_order;
        $("processNameInput").value = process.process_name || "";

        $("processModalTitle").textContent = "แก้ไข PROCESS";
        $("saveProcessBtn").textContent = "บันทึกการแก้ไข";

        showModal("processModal");
    }

    /* =====================================================
       SAVE PROCESS
    ===================================================== */

    async function saveProcess(event) {
        event.preventDefault();

        if (!selectedPart) {
            notify("ไม่พบ PART ที่เลือก");
            return;
        }

        const button = $("saveProcessBtn");

        const id = $("processId").value;

        const order = Number($("processNoInput").value);
        const name = $("processNameInput").value.trim();

        if (!Number.isInteger(order) || order < 1 || !name) {
            notify("กรุณาตรวจสอบ PROCESS NO. และ PROCESS NAME");
            return;
        }

        const duplicate = processes.find(p =>
            Number(p.part_id) === Number(selectedPart.id) &&
            Number(p.process_order) === order &&
            Number(p.id) !== Number(id)
        );

        if (duplicate) {
            notify("PROCESS NO. นี้มีอยู่แล้วใน PART นี้");
            return;
        }

        setButtonLoading(button, true);

        try {
            const payload = {
                process_order: order,
                process_name: name
            };

            let result;

            if (id) {
                result = await db
                    .from("tnc_processes")
                    .update(payload)
                    .eq("id", id);
            } else {
                payload.part_id = selectedPart.id;
                payload.active = true;

                result = await db
                    .from("tnc_processes")
                    .insert(payload);
            }

            if (result.error) throw result.error;

            hideModal("processModal");

            await loadData();

            notify(id
                ? "แก้ไข PROCESS เรียบร้อย"
                : "เพิ่ม PROCESS เรียบร้อย\nระบบสร้าง QR REPORT / PM / SPARE ให้อัตโนมัติ");

        } catch (error) {
            console.error(error);

            if (error.code === "23505") {
                notify("PROCESS NO. นี้มีอยู่แล้ว");
            } else {
                notify("บันทึก PROCESS ไม่สำเร็จ\n" + error.message);
            }

        } finally {
            setButtonLoading(button, false);
        }
    }

    /* =====================================================
       TOGGLE PART ACTIVE
       ไม่ลบข้อมูลออกจากฐานข้อมูล
    ===================================================== */

    async function togglePart(id) {
        const part = getPartById(id);

        if (!part) return;

        const nextActive = !part.active;

        const message = nextActive
            ? `เปิดใช้งาน PART ${part.part_no} ?`
            : `ปิดใช้งาน PART ${part.part_no} ?`;

        if (!confirm(message)) return;

        try {
            const { error } = await db
                .from("tnc_parts")
                .update({ active: nextActive })
                .eq("id", id);

            if (error) throw error;

            const partProcessIds = processes
                .filter(p => Number(p.part_id) === Number(id))
                .map(p => p.id);

            if (partProcessIds.length) {
                const { error: processError } = await db
                    .from("tnc_processes")
                    .update({ active: nextActive })
                    .in("id", partProcessIds);

                if (processError) throw processError;

                const { error: qrError } = await db
                    .from("tnc_qr_codes")
                    .update({ active: nextActive })
                    .in("process_id", partProcessIds);

                if (qrError) throw qrError;
            }

            await loadData();

            notify(nextActive
                ? "เปิดใช้งาน PART เรียบร้อย"
                : "ปิดใช้งาน PART เรียบร้อย");

        } catch (error) {
            console.error(error);
            notify("เปลี่ยนสถานะ PART ไม่สำเร็จ\n" + error.message);
        }
    }

    /* =====================================================
       TOGGLE PROCESS ACTIVE
    ===================================================== */

    async function toggleProcess(id) {
        const process = getProcessById(id);

        if (!process) return;

        const nextActive = !process.active;

        if (!confirm(
            `${nextActive ? "เปิด" : "ปิด"}ใช้งาน PROCESS ${process.process_name} ?`
        )) return;

        try {
            const { error } = await db
                .from("tnc_processes")
                .update({ active: nextActive })
                .eq("id", id);

            if (error) throw error;

            const { error: qrError } = await db
                .from("tnc_qr_codes")
                .update({ active: nextActive })
                .eq("process_id", id);

            if (qrError) throw qrError;

            await loadData();

            notify(nextActive
                ? "เปิดใช้งาน PROCESS เรียบร้อย"
                : "ปิดใช้งาน PROCESS เรียบร้อย");

        } catch (error) {
            console.error(error);
            notify("เปลี่ยนสถานะ PROCESS ไม่สำเร็จ\n" + error.message);
        }
    }

    /* =====================================================
       EVENT LISTENERS
    ===================================================== */

    $("addPartBtn").addEventListener("click", openAddPart);

    $("refreshBtn").addEventListener("click", loadData);

    $("searchInput").addEventListener("input", applySearch);

    $("prevBtn").addEventListener("click", () => {
        if (currentPage > 1) {
            currentPage--;
            renderPartsTable();
        }
    });

    $("nextBtn").addEventListener("click", () => {
        const totalPages = Math.max(
            1,
            Math.ceil(filteredParts.length / PAGE_SIZE)
        );

        if (currentPage < totalPages) {
            currentPage++;
            renderPartsTable();
        }
    });

    $("closeDetailBtn").addEventListener("click", closeDetail);

    $("addProcessBtn").addEventListener("click", openAddProcess);

    $("partForm").addEventListener("submit", savePart);

    $("processForm").addEventListener("submit", saveProcess);

    /* =====================================================
       TABLE ACTIONS
    ===================================================== */

    $("partsTable").addEventListener("click", event => {
        const button = event.target.closest("[data-action]");

        if (!button) return;

        const action = button.dataset.action;
        const id = button.dataset.id;

        if (action === "detail") {
            openDetail(id);
        }

        if (action === "edit-part") {
            openEditPart(id);
        }

        if (action === "toggle-part") {
            togglePart(id);
        }
    });

    $("processList").addEventListener("click", event => {
        const button = event.target.closest("[data-action]");

        if (!button) return;

        const action = button.dataset.action;
        const id = button.dataset.id;

        if (action === "edit-process") {
            openEditProcess(id);
        }

        if (action === "toggle-process") {
            toggleProcess(id);
        }
    });

    /* =====================================================
       MODAL CLOSE
    ===================================================== */

    document.querySelectorAll("[data-close]").forEach(button => {
        button.addEventListener("click", () => {
            hideModal(button.dataset.close);
        });
    });

    document.querySelectorAll(".modal-backdrop").forEach(backdrop => {
        backdrop.addEventListener("click", event => {
            if (event.target === backdrop) {
                backdrop.classList.remove("show");
            }
        });
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            hideModal("partModal");
            hideModal("processModal");
        }
    });

    /* =====================================================
       START
    ===================================================== */

    loadData();

})();
