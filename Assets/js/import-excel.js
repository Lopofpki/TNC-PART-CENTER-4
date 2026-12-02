
/* =====================================================
   TNC PART CENTER
   EXCEL IMPORT CENTER
   File: Assets/js/import-excel.js

   Excel columns:
   CUSTOMER | PART NO | PART NAME | PROCESS

   - Supports merged cells / blank repeated cells
   - Preserves Excel row order
   - Creates PROCESS numbers in that order
   - Does not delete existing data
===================================================== */

(() => {
    "use strict";

    const db = window.TNC?.db;
    const $ = id => document.getElementById(id);

    if (!db) {
        alert("ไม่พบ Supabase กรุณาตรวจสอบ Assets/js/supabase.js");
        return;
    }

    let workbookRows = [];
    let preparedRows = [];
    let importRunning = false;

    const aliases = {
        customer: [
            "CUSTOMER", "CUSTOMER NAME", "ลูกค้า"
        ],
        part_no: [
            "PART NO", "PARTNO", "PART NUMBER", "PART NO.", "PART", "รหัส PART"
        ],
        part_name: [
            "PART NAME", "PARTNAME", "ชื่อ PART", "ชื่อชิ้นงาน"
        ],
        process: [
            "PROCESS", "PROCESS NAME", "PROCESS TYPE", "กระบวนการ"
        ]
    };

    function normalizeHeader(value) {
        return String(value ?? "")
            .trim()
            .toUpperCase()
            .replace(/[\s._-]+/g, "");
    }

    function clean(value) {
        return String(value ?? "").trim();
    }

    function escapeHTML(value) {
        return window.TNC.escapeHTML(value);
    }

    function log(message) {
        const box = $("importLog");
        box.textContent += `\n${message}`;
        box.scrollTop = box.scrollHeight;
    }

    function setProgress(done, total, message) {
        const percent = total
            ? Math.round((done / total) * 100)
            : 0;

        $("progressBar").style.width = `${percent}%`;
        $("progressText").textContent =
            `${message} (${done}/${total}) · ${percent}%`;
    }

    function setBusy(value) {
        importRunning = value;

        $("importBtn").disabled = value || preparedRows.length === 0;
        $("previewBtn").disabled = value || workbookRows.length === 0;
        $("selectFileBtn").disabled = value;
        $("clearBtn").disabled = value;
    }

    function findHeaderRow(rows) {
        const maxScan = Math.min(rows.length, 30);

        for (let rowIndex = 0; rowIndex < maxScan; rowIndex++) {
            const cells = rows[rowIndex] || [];
            const normalized = cells.map(normalizeHeader);

            const mapping = {};

            for (const [field, names] of Object.entries(aliases)) {
                const possible = names.map(normalizeHeader);
                mapping[field] = normalized.findIndex(
                    value => possible.includes(value)
                );
            }

            const requiredFound =
                mapping.customer >= 0 &&
                mapping.part_no >= 0 &&
                mapping.part_name >= 0 &&
                mapping.process >= 0;

            if (requiredFound) {
                return {
                    rowIndex,
                    mapping
                };
            }
        }

        throw new Error(
            "หาแถวหัวตารางไม่พบ ต้องมี CUSTOMER, PART NO, PART NAME และ PROCESS"
        );
    }

    /* =================================================
       READ EXCEL
    ================================================= */

    function readExcel(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();

            reader.onload = event => {
                try {
                    const data = new Uint8Array(event.target.result);

                    const workbook = XLSX.read(data, {
                        type: "array",
                        cellDates: false
                    });

                    const firstSheet = workbook.SheetNames[0];

                    if (!firstSheet) {
                        throw new Error("ไม่พบ Sheet ในไฟล์ Excel");
                    }

                    const sheet = workbook.Sheets[firstSheet];

                    const rows = XLSX.utils.sheet_to_json(sheet, {
                        header: 1,
                        defval: "",
                        raw: false,
                        blankrows: false
                    });

                    resolve(rows);

                } catch (error) {
                    reject(error);
                }
            };

            reader.onerror = () => {
                reject(new Error("อ่านไฟล์ Excel ไม่สำเร็จ"));
            };

            reader.readAsArrayBuffer(file);
        });
    }

    /* =================================================
       PREPARE ROWS

       Fill down CUSTOMER / PART NO / PART NAME.
       This supports Excel merged cells.
    ================================================= */

    function prepareData(rows) {
        const { rowIndex, mapping } = findHeaderRow(rows);

        let lastCustomer = "";
        let lastPartNo = "";
        let lastPartName = "";

        const result = [];

        for (let i = rowIndex + 1; i < rows.length; i++) {
            const row = rows[i] || [];

            let customer = clean(row[mapping.customer]);
            let partNo = clean(row[mapping.part_no]);
            let partName = clean(row[mapping.part_name]);
            const process = clean(row[mapping.process]);

            if (customer) lastCustomer = customer;
            else customer = lastCustomer;

            if (partNo) lastPartNo = partNo;
            else partNo = lastPartNo;

            if (partName) lastPartName = partName;
            else partName = lastPartName;

            // Skip fully empty rows.
            if (!customer && !partNo && !partName && !process) {
                continue;
            }

            const errors = [];

            if (!customer) errors.push("ไม่มี CUSTOMER");
            if (!partNo) errors.push("ไม่มี PART NO");
            if (!partName) errors.push("ไม่มี PART NAME");
            if (!process) errors.push("ไม่มี PROCESS");

            result.push({
                excelRow: i + 1,
                customer,
                part_no: partNo,
                part_name: partName,
                process,
                process_no: null,
                errors
            });
        }

        // Number PROCESS rows in the exact Excel order per PART.
        const counters = new Map();

        result.forEach(item => {
            if (item.errors.length) return;

            const key = `${item.customer}|||${item.part_no}`;

            counters.set(key, (counters.get(key) || 0) + 1);
            item.process_no = counters.get(key);
        });

        return result;
    }

    /* =================================================
       PREVIEW
    ================================================= */

    function renderPreview() {
        const valid = preparedRows.filter(row => !row.errors.length);
        const invalid = preparedRows.filter(row => row.errors.length);

        const partKeys = new Set(
            valid.map(row => `${row.customer}|||${row.part_no}`)
        );

        $("countRows").textContent = preparedRows.length;
        $("countParts").textContent = partKeys.size;
        $("countProcesses").textContent = valid.length;
        $("countErrors").textContent = invalid.length;

        $("previewStatus").textContent = invalid.length
            ? `พบข้อมูลไม่ครบ ${invalid.length} แถว กรุณาตรวจสอบก่อนนำเข้า`
            : `ตรวจสอบแล้ว ${valid.length} แถว พร้อมนำเข้า`;

        $("previewStatus").style.color =
            invalid.length ? "#dc2626" : "#16a34a";

        const tbody = $("previewTable");

        if (!preparedRows.length) {
            tbody.innerHTML = `
                <tr><td colspan="7" class="empty-state">
                    ไม่พบข้อมูลในไฟล์
                </td></tr>
            `;
            $("importBtn").disabled = true;
            return;
        }

        // Show up to 500 preview rows to keep the page responsive.
        const displayRows = preparedRows.slice(0, 500);

        tbody.innerHTML = displayRows.map((row, index) => {
            const isValid = row.errors.length === 0;

            return `
                <tr>
                    <td>${index + 1}</td>
                    <td>${escapeHTML(row.customer)}</td>
                    <td>${escapeHTML(row.part_no)}</td>
                    <td>${escapeHTML(row.part_name)}</td>
                    <td>${row.process_no ?? "-"}</td>
                    <td>${escapeHTML(row.process)}</td>
                    <td>
                        ${isValid
                            ? '<span class="badge badge-success">พร้อม</span>'
                            : `<span class="badge badge-danger">${escapeHTML(row.errors.join(", "))}</span>`
                        }
                    </td>
                </tr>
            `;
        }).join("");

        if (preparedRows.length > 500) {
            tbody.innerHTML += `
                <tr>
                    <td colspan="7" style="text-align:center;color:#64748b">
                        แสดงตัวอย่าง 500 แถวแรก จากทั้งหมด ${preparedRows.length} แถว
                    </td>
                </tr>
            `;
        }

        $("importBtn").disabled =
            valid.length === 0 || importRunning;
    }

    async function previewFile() {
        try {
            preparedRows = prepareData(workbookRows);
            renderPreview();
        } catch (error) {
            console.error(error);
            alert(error.message);
        }
    }

    /* =================================================
       UPSERT PART

       Match using CUSTOMER + PART NO.
       Existing PART is updated; new PART is inserted.
    ================================================= */

    async function savePart(item) {
        const { data: existing, error: findError } = await db
            .from("tnc_parts")
            .select("id,part_name")
            .eq("customer", item.customer)
            .eq("part_no", item.part_no)
            .maybeSingle();

        if (findError) throw findError;

        if (existing) {
            const { data, error } = await db
                .from("tnc_parts")
                .update({
                    part_name: item.part_name,
                    updated_at: new Date().toISOString()
                })
                .eq("id", existing.id)
                .select("id")
                .single();

            if (error) throw error;
            return data.id;
        }

        const { data, error } = await db
            .from("tnc_parts")
            .insert({
                customer: item.customer,
                part_no: item.part_no,
                part_name: item.part_name,
                active: true
            })
            .select("id")
            .single();

        if (error) throw error;
        return data.id;
    }

    /* =================================================
       SAVE PROCESSES

       Preserve row order and allow repeated process names.
       PROCESS 1 and PROCESS 2 can both be "Single Die".
    ================================================= */

    async function saveProcesses(partId, rows) {
        for (const item of rows) {
            const { data: existing, error: findError } = await db
                .from("tnc_processes")
                .select("id")
                .eq("part_id", partId)
                .eq("process_no", item.process_no)
                .maybeSingle();

            if (findError) throw findError;

            if (existing) {
                const { error } = await db
                    .from("tnc_processes")
                    .update({
                        process_name: item.process,
                        active: true,
                        updated_at: new Date().toISOString()
                    })
                    .eq("id", existing.id);

                if (error) throw error;

            } else {
                const { error } = await db
                    .from("tnc_processes")
                    .insert({
                        part_id: partId,
                        process_no: item.process_no,
                        process_name: item.process,
                        active: true
                    });

                if (error) throw error;
            }
        }
    }

    /* =================================================
       IMPORT
    ================================================= */

    async function importData() {
        if (importRunning) return;

        const validRows = preparedRows.filter(row => !row.errors.length);
        const invalidRows = preparedRows.filter(row => row.errors.length);

        if (!validRows.length) {
            alert("ไม่มีข้อมูลที่พร้อมนำเข้า");
            return;
        }

        if (invalidRows.length) {
            alert(
                `พบข้อมูลไม่ครบ ${invalidRows.length} แถว\n` +
                "กรุณาแก้ไข Excel แล้วเลือกไฟล์ใหม่ก่อนนำเข้า"
            );
            return;
        }

        const grouped = new Map();

        for (const row of validRows) {
            const key = `${row.customer}|||${row.part_no}`;

            if (!grouped.has(key)) {
                grouped.set(key, {
                    customer: row.customer,
                    part_no: row.part_no,
                    part_name: row.part_name,
                    rows: []
                });
            }

            grouped.get(key).rows.push(row);
        }

        const parts = Array.from(grouped.values());

        const confirmed = confirm(
            `ยืนยันนำเข้าข้อมูลหรือไม่?\n\n` +
            `PART: ${parts.length}\n` +
            `PROCESS: ${validRows.length}\n\n` +
            `ข้อมูล PART ที่มีอยู่จะถูกอัปเดตชื่อ PART\n` +
            `PROCESS ตามลำดับเดิมจะถูกอัปเดตหรือเพิ่ม\n` +
            `ข้อมูลประวัติเดิมจะไม่ถูกลบ`
        );

        if (!confirmed) return;

        setBusy(true);

        $("importLog").textContent = "เริ่มนำเข้าข้อมูล...";
        $("progressBar").style.width = "0%";

        let success = 0;
        let failed = 0;

        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];

            try {
                const partId = await savePart(part);
                await saveProcesses(partId, part.rows);

                success++;

                log(
                    `✓ ${part.customer} | ${part.part_no} | ` +
                    `${part.part_name} | ${part.rows.length} PROCESS`
                );

            } catch (error) {
                failed++;

                log(
                    `✗ ${part.customer} | ${part.part_no} | ERROR: ` +
                    `${error.message || error}`
                );
            }

            setProgress(
                i + 1,
                parts.length,
                "กำลังนำเข้า PART"
            );
        }

        log("");
        log("========== IMPORT SUMMARY ==========");
        log(`PART สำเร็จ: ${success}`);
        log(`PART ผิดพลาด: ${failed}`);
        log(`PROCESS ในไฟล์: ${validRows.length}`);
        log("====================================");

        $("progressText").textContent =
            `เสร็จสิ้น · สำเร็จ ${success} PART · ผิดพลาด ${failed} PART`;

        setBusy(false);

        alert(
            `นำเข้าข้อมูลเสร็จแล้ว\n\n` +
            `สำเร็จ: ${success} PART\n` +
            `ผิดพลาด: ${failed} PART\n\n` +
            `ตรวจสอบรายละเอียดได้ที่ Import Log`
        );
    }

    /* =================================================
       FILE HANDLING
    ================================================= */

    async function handleFile(file) {
        if (!file) return;

        const allowed = /\.(xlsx|xls)$/i.test(file.name);

        if (!allowed) {
            alert("กรุณาเลือกไฟล์ .xlsx หรือ .xls เท่านั้น");
            return;
        }

        try {
            $("fileName").textContent = `ไฟล์: ${file.name}`;
            $("previewStatus").textContent = "กำลังอ่านไฟล์...";

            $("previewBtn").disabled = true;
            $("importBtn").disabled = true;

            workbookRows = await readExcel(file);
            preparedRows = [];

            $("previewBtn").disabled = false;

            await previewFile();

        } catch (error) {
            console.error(error);
            alert(`อ่าน Excel ไม่สำเร็จ\n${error.message}`);

            $("previewStatus").textContent = "อ่านไฟล์ไม่สำเร็จ";
        }
    }

    function clearAll() {
        if (importRunning) return;

        workbookRows = [];
        preparedRows = [];

        $("excelFile").value = "";
        $("fileName").textContent = "";
        $("countRows").textContent = "0";
        $("countParts").textContent = "0";
        $("countProcesses").textContent = "0";
        $("countErrors").textContent = "0";

        $("previewStatus").textContent = "";
        $("previewTable").innerHTML = `
            <tr>
                <td colspan="7" class="empty-state">
                    กรุณาเลือกไฟล์ Excel ก่อน
                </td>
            </tr>
        `;

        $("previewBtn").disabled = true;
        $("importBtn").disabled = true;

        $("progressBar").style.width = "0%";
        $("progressText").textContent = "ยังไม่ได้เริ่มนำเข้า";
        $("importLog").textContent = "รอการนำเข้าข้อมูล...";
    }

    /* =================================================
       EVENTS
    ================================================= */

    function init() {
        $("selectFileBtn").addEventListener("click", () => {
            $("excelFile").click();
        });

        $("excelFile").addEventListener("change", event => {
            handleFile(event.target.files[0]);
        });

        $("previewBtn").addEventListener("click", previewFile);
        $("importBtn").addEventListener("click", importData);
        $("clearBtn").addEventListener("click", clearAll);

        const dropArea = $("dropArea");

        ["dragenter", "dragover"].forEach(eventName => {
            dropArea.addEventListener(eventName, event => {
                event.preventDefault();
                dropArea.classList.add("dragover");
            });
        });

        ["dragleave", "drop"].forEach(eventName => {
            dropArea.addEventListener(eventName, event => {
                event.preventDefault();
                dropArea.classList.remove("dragover");
            });
        });

        dropArea.addEventListener("drop", event => {
            const file = event.dataTransfer.files[0];
            handleFile(file);
        });
    }

    document.addEventListener("DOMContentLoaded", init);

})();
