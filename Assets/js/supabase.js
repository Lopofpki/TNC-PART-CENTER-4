
/* =====================================================
   TNC PART CENTER
   CENTRAL SUPABASE CONNECTION
   File: Assets/js/supabase.js
===================================================== */

(() => {
    "use strict";

    const SUPABASE_URL =
        "https://enmzfxdswzhatvcenrds.supabase.co";

    const SUPABASE_KEY =
        "sb_publishable_DkoWB0IDDgodellT5vgcLQ_YdqIhKdI";

    if (!window.supabase) {
        console.error(
            "TNC ERROR: Supabase JS library is not loaded."
        );
        return;
    }

    if (window.TNC?.db) {
        console.warn("TNC Supabase already initialized.");
        return;
    }

    const db = window.supabase.createClient(
        SUPABASE_URL,
        SUPABASE_KEY,
        {
            auth: {
                persistSession: false,
                autoRefreshToken: false,
                detectSessionInUrl: false
            }
        }
    );

    /* ================================================
       URL HELPERS
    ================================================ */

    function getParams() {
        return new URLSearchParams(window.location.search);
    }

    function getParam(name) {
        return getParams().get(name);
    }

    /* ================================================
       PART HELPERS
    ================================================ */

    async function getPartById(partId) {
        const { data, error } = await db
            .from("tnc_parts")
            .select("*")
            .eq("id", partId)
            .maybeSingle();

        if (error) throw error;
        return data;
    }

    async function getPartByCustomerAndNo(customer, partNo) {
        const { data, error } = await db
            .from("tnc_parts")
            .select("*")
            .eq("customer", customer)
            .eq("part_no", partNo)
            .maybeSingle();

        if (error) throw error;
        return data;
    }

    /* ================================================
       PROCESS HELPERS
       ใช้ process_order ตาม Schema ปัจจุบัน
    ================================================ */

    async function getProcesses(partId) {
        const { data, error } = await db
            .from("tnc_processes")
            .select("*")
            .eq("part_id", partId)
            .order("process_order", {
                ascending: true
            });

        if (error) throw error;
        return data || [];
    }

    /* ================================================
       PAGINATION
       ================================================ */

    async function getAllRows(
        table,
        select = "*",
        pageSize = 1000
    ) {
        const allRows = [];
        let from = 0;

        while (true) {
            const to = from + pageSize - 1;

            const { data, error } = await db
                .from(table)
                .select(select)
                .range(from, to);

            if (error) throw error;

            allRows.push(...(data || []));

            if (!data || data.length < pageSize) {
                break;
            }

            from += pageSize;
        }

        return allRows;
    }

    /* ================================================
       HTML SAFETY
       ================================================ */

    function escapeHTML(value) {
        return String(value ?? "").replace(
            /[&<>"']/g,
            char => ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#039;"
            })[char]
        );
    }

    /* ================================================
       ERROR HANDLER
       ================================================ */

    function showError(
        error,
        prefix = "เกิดข้อผิดพลาด"
    ) {
        console.error(prefix, error);

        const message =
            error?.message ||
            error?.details ||
            String(error);

        alert(`${prefix}\n${message}`);
    }

    /* ================================================
       GLOBAL TNC OBJECT
       ================================================ */

    window.TNC = {
        db,

        getParams,
        getParam,

        getPartById,
        getPartByCustomerAndNo,
        getProcesses,

        getAllRows,
        escapeHTML,
        showError
    };

    console.log(
        "TNC PART CENTER: Supabase connected."
    );
})();
