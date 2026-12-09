// Security Check: Ensure only logged-in Nurse or Dentist can access
const staff = JSON.parse(localStorage.getItem('clinicUser'));
if (!staff || (staff.role !== 'Nurse' && staff.role !== 'Dentist')) {
    window.location.href = 'index.html';
}

document.getElementById('staffNameLabel').textContent = staff.name;
document.getElementById('staffRoleLabel').textContent = staff.role;

// Show Nurse form OR Dentist form based on role
if (staff.role === 'Nurse') {
    document.getElementById('nurseForm').classList.remove('hidden');
    document.getElementById('consultFormTitle').textContent = 'Log Medical Consultation (Nurse)';
} else {
    document.getElementById('dentistForm').classList.remove('hidden');
    document.getElementById('consultFormTitle').textContent = 'Log Dental Procedure (Dentist)';
}

// Toggle Nurse Vital Input Boxes when Checkboxes Change
document.querySelectorAll('.vital-toggle').forEach(cb => {
    cb.onchange = () => {
        const inputEl = document.getElementById(cb.dataset.target);
        if (cb.checked) {
            inputEl.classList.remove('hidden');
        } else {
            inputEl.classList.add('hidden');
            inputEl.value = '';
        }
    };
});

// Auto-calculate 6 months ahead for Dental Cleaning
document.getElementById('denDate').onchange = (e) => {
    if (document.getElementById('denProcedure').value === 'Dental Cleaning' && e.target.value) {
        const d = new Date(e.target.value);
        d.setMonth(d.getMonth() + 6);
        document.getElementById('nextCleaningDue').value = d.toLocaleDateString('en-CA');
    }
};

// Logout
document.getElementById('logoutBtn').onclick = () => {
    localStorage.removeItem('clinicUser');
    window.location.href = 'index.html';
};

// Sidebar Screen Switcher
function switchTab(sectionId) {
    document.querySelectorAll('main section').forEach(sec => sec.classList.add('hidden'));
    document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
    document.getElementById(sectionId).classList.remove('hidden');
    document.querySelector(`.nav-btn[data-target="${sectionId}"]`).classList.add('active');
}

document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.target);
});

// Global State
let allAppointments = [];
let allSchedules = [];
let allStudents = [];
let currentCalDate = new Date();
let selectedDateStr = new Date().toLocaleDateString('en-CA');


async function loadAllData() {
    const apptRes = await fetch(`/api/admin-appointments/${staff.id}`);
    allAppointments = await apptRes.json();

    const schedRes = await fetch('/api/staff-schedules');
    const rawSchedules = await schedRes.json();
    allSchedules = rawSchedules.filter(s => s.admin_id === staff.id);

    const overRes = await fetch('/api/admin-overview');
    const overview = await overRes.json();
    allStudents = overview.students;

    populateAppointmentDropdown();

    renderOverview(overview);
    renderCalendar();
    selectCalendarDate(selectedDateStr);
    renderRecordsAndLogs(overview);
    renderStudentDirectory();
}

function populateAppointmentDropdown() {
    const activeAppts = allAppointments.filter(a => a.status === 'Pending' || a.status === 'Confirmed');
    const selectEl = document.getElementById(staff.role === 'Nurse' ? 'medApptSelect' : 'denApptSelect');
    const walkInEl = document.getElementById(staff.role === 'Nurse' ? 'medWalkInStudent' : 'denWalkInStudent');

    selectEl.innerHTML = '<option value="">-- Choose an Active Student Appointment --</option>';
    activeAppts.forEach(a => {
        selectEl.innerHTML += `
            <option value="${a.appointment_id}" data-userid="${a.user_id}" data-date="${a.formatted_date}" data-service="${a.service_type}">
                Appt #${a.appointment_id} — ${a.user_firstname} ${a.user_lastname} (${a.formatted_date} | ${a.service_type})
            </option>
        `;
    });

    if (walkInEl) {
        walkInEl.innerHTML = '<option value="">-- Walk-In Patient (No Appointment Needed) --</option>';
        allStudents.forEach(s => {
            walkInEl.innerHTML += `<option value="${s.user_id}">${s.user_lastname}, ${s.user_firstname} (${s.pup_id_number} — ${s.program || 'PUP'})</option>`;
        });
        walkInEl.onchange = (e) => {
            if (!e.target.value) return;
            selectEl.value = '';
            const today = new Date().toLocaleDateString('en-CA');
            if (staff.role === 'Nurse') {
                document.getElementById('medApptId').value = '';
                document.getElementById('medUserId').value = e.target.value;
                document.getElementById('medDate').value = today;
            } else {
                document.getElementById('denApptId').value = '';
                document.getElementById('denUserId').value = e.target.value;
                document.getElementById('denDate').value = today;
            }
        };
    }

    selectEl.onchange = (e) => {
        const opt = e.target.options[e.target.selectedIndex];
        if (!opt || !opt.value) return;
        if (walkInEl) walkInEl.value = '';
        applyAppointmentToForm(opt.value, opt.dataset.userid, opt.dataset.date, opt.dataset.service);
    };
}

function applyAppointmentToForm(apptId, userId, dateStr, serviceType) {
    if (staff.role === 'Nurse') {
        document.getElementById('medApptSelect').value = apptId;
        document.getElementById('medApptId').value = apptId;
        document.getElementById('medUserId').value = userId;
        document.getElementById('medDate').value = dateStr;
        document.getElementById('consultationType').value = serviceType;

        // Auto-check matching vitals for BMI or Blood Pressure visits!
        if (serviceType === 'BMI / Height & Weight Check') {
            document.querySelectorAll('.vital-toggle').forEach(cb => {
                cb.checked = (cb.dataset.target === 'height' || cb.dataset.target === 'weight');
                cb.onchange();
            });
        } else if (serviceType === 'Blood Pressure Check') {
            document.querySelectorAll('.vital-toggle').forEach(cb => {
                cb.checked = (cb.dataset.target === 'bp');
                cb.onchange();
            });
        }
    } else {
        document.getElementById('denApptSelect').value = apptId;
        document.getElementById('denApptId').value = apptId;
        document.getElementById('denUserId').value = userId;
        document.getElementById('denDate').value = dateStr;
        document.getElementById('denProcedure').value = serviceType;
        if (serviceType === 'Dental Cleaning') {
            const d = new Date(dateStr);
            d.setMonth(d.getMonth() + 6);
            document.getElementById('nextCleaningDue').value = d.toLocaleDateString('en-CA');
        }
    }
}

// Render Overview Screen (Uses Local Manila Date + Inline Note Box)
function renderOverview(overview) {
    const todayStr = new Date().toLocaleDateString('en-CA'); // Exact Manila YYYY-MM-DD!

    const activeUpcoming = allAppointments.filter(a =>
        (a.status === 'Pending' || a.status === 'Confirmed') && a.formatted_date >= todayStr
    );

    activeUpcoming.sort((a, b) => {
        if (a.status !== b.status) return a.status === 'Pending' ? -1 : 1;
        if (a.status === 'Pending') return a.appointment_id - b.appointment_id;
        return `${a.formatted_date} ${a.start_time}`.localeCompare(`${b.formatted_date} ${b.start_time}`);
    });

    document.getElementById('statTodayCount').textContent = activeUpcoming.filter(a => a.formatted_date === todayStr).length;
    document.getElementById('statPendingCount').textContent = activeUpcoming.filter(a => a.status === 'Pending').length;
    document.getElementById('statTotalVisits').textContent = staff.role === 'Nurse' ? overview.medical.length : overview.dental.length;

    const ovBody = document.getElementById('overviewApptBody');
    ovBody.innerHTML = activeUpcoming.length ? '' : '<tr><td colspan="5">No pending or upcoming appointments.</td></tr>';

    activeUpcoming.forEach(a => {
        const actionButtons = a.status === 'Pending'
            ? `<div style="display:flex; gap:4px; align-items:center;">
                   <input type="text" id="ovNote-${a.appointment_id}" value="${a.requirement_notes || ''}" placeholder="Note for student..." style="padding:4px 6px; font-size:0.8rem; width:150px;">
                   <button class="btn-sm btn-green" onclick="updateApptStatus(${a.appointment_id}, 'Confirmed', 'ovNote-${a.appointment_id}')">Confirm</button>
                   <button class="btn-sm btn-red" onclick="updateApptStatus(${a.appointment_id}, 'Cancelled')">Cancel</button>
               </div>`
            : `<button class="btn-sm btn-blue" onclick="goToConsultForm(${a.appointment_id}, ${a.user_id}, '${a.formatted_date}', '${a.service_type}')">Log Visit</button>
               <button class="btn-sm btn-red" onclick="updateApptStatus(${a.appointment_id}, 'Cancelled')">Cancel</button>`;

        ovBody.innerHTML += `
            <tr>
                <td><strong>${a.formatted_date}</strong> (${a.start_time.slice(0, 5)} - ${a.end_time.slice(0, 5)})</td>
                <td>${a.user_firstname} ${a.user_lastname}</td>
                <td>${a.service_type}</td>
                <td><strong>${a.status}</strong></td>
                <td>${actionButtons}</td>
            </tr>
        `;
    });

    const trendsBody = document.getElementById('trendsBody');
    trendsBody.innerHTML = overview.trends.length ? '' : '<tr><td colspan="5">No visit statistics yet.</td></tr>';
    overview.trends.forEach(t => {
        trendsBody.innerHTML += `<tr><td>${t.visit_month}</td><td>${t.service_category}</td><td><strong>${t.program || 'Unspecified'}</strong></td><td>${t.case_type}</td><td><strong>${t.total_cases}</strong></td></tr>`;
    });
    if (typeof filterCaseTrends === 'function') filterCaseTrends();

}


// Render Monthly Calendar
function renderCalendar() {
    const year = currentCalDate.getFullYear();
    const month = currentCalDate.getMonth();
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    document.getElementById('calMonthTitle').textContent = `${monthNames[month]} ${year}`;

    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const grid = document.getElementById('calendarDaysGrid');
    grid.innerHTML = '';

    for (let i = 0; i < firstDay; i++) {
        grid.innerHTML += `<div class="cal-cell empty"></div>`;
    }

    for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const dayScheds = allSchedules.filter(s => s.schedule_date === dateStr);
        const dayAppts = allAppointments.filter(a => a.formatted_date === dateStr && a.status !== 'Cancelled');

        const availShift = dayScheds.find(s => s.schedule_type === 'Available');
        const unavailBlocks = dayScheds.filter(s => s.schedule_type === 'Unavailable');

        const isFullDayBlocked = unavailBlocks.some(u =>
            !availShift || (u.start_time <= availShift.start_time && u.end_time >= availShift.end_time)
        );

        let badgesHTML = '';
        let cellBg = '';
        let hoverTitle = 'Available shift set';
        let clickAttr = `onclick="selectCalendarDate('${dateStr}')"`;

        if (isFullDayBlocked) {
            badgesHTML += `<span class="badge badge-unavail">Unavailable</span>`;
            hoverTitle = 'Marked unavailable';
        } else if (availShift) {
            badgesHTML += `<span class="badge badge-avail">Available</span>`;
            if (unavailBlocks.length > 0) hoverTitle = 'Available (partial hours blocked)';
        } else {
            cellBg = 'background:#eeeeee; color:#888888; cursor:not-allowed;';
            hoverTitle = 'No shift on this day';
            badgesHTML += `<span class="badge" style="background:#dddddd; color:#666666;">No shift</span>`;
            if (dayAppts.length === 0) {
                clickAttr = '';
            }
        }

        if (dayAppts.length > 0) badgesHTML += `<span class="badge badge-appt">${dayAppts.length} Appt(s)</span>`;

        const selectedClass = dateStr === selectedDateStr ? 'selected' : '';
        grid.innerHTML += `
            <div class="cal-cell ${selectedClass}" style="${cellBg}" title="${hoverTitle}" ${clickAttr}>
                <span class="cal-num">${day}</span>
                ${badgesHTML}
            </div>
        `;
    }
}


document.getElementById('prevMonthBtn').onclick = () => { currentCalDate.setMonth(currentCalDate.getMonth() - 1); renderCalendar(); };
document.getElementById('nextMonthBtn').onclick = () => { currentCalDate.setMonth(currentCalDate.getMonth() + 1); renderCalendar(); };

// Right-Side Day Details Panel (With Remove Shift Button)
window.selectCalendarDate = (dateStr) => {
    selectedDateStr = dateStr;
    renderCalendar();

    document.getElementById('selectedDateTitle').textContent = dateStr;
    document.getElementById('dayActionsBox').classList.remove('hidden');

    const dayScheds = allSchedules.filter(s => s.schedule_date === dateStr);
    const statusBox = document.getElementById('selectedDateStatus');
    if (dayScheds.length === 0) {
        statusBox.innerHTML = 'No shift set for this date yet.';
    } else {
        statusBox.innerHTML = dayScheds.map(s => `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; background:#f8f9fa; padding:4px 8px; border-radius:4px;">
                <span><strong>${s.schedule_type}:</strong> ${s.start_time.slice(0, 5)}-${s.end_time.slice(0, 5)} ${s.reason ? `(${s.reason})` : ''}</span>
                <button class="btn-sm btn-red" onclick="deleteSchedule(${s.schedule_id})">Remove</button>
            </div>
        `).join('');
    }

    // Filter out cancelled appointments so only active/completed ones appear
    const dayAppts = allAppointments.filter(a => a.formatted_date === dateStr && a.status !== 'Cancelled');
    const listBox = document.getElementById('dayAppointmentsList');
    listBox.innerHTML = dayAppts.length ? '' : '<p style="font-size:0.85rem; color:#777;">No active appointments on this date.</p>';

    dayAppts.forEach(a => {
        const allergy = a.allergies && a.allergies.toLowerCase() !== 'none'
            ? `<span class="allergy-tag">Allergy: ${a.allergies}</span>` : '';

        const isCompleted = a.status === 'Completed';
        const controlsHTML = isCompleted ? '' : `
            <input type="text" id="reqNote-${a.appointment_id}" value="${a.requirement_notes || ''}" placeholder="Clinic note / requirement for student (e.g., Bring PE form)" style="margin-top:0.5rem; padding:0.45rem; font-size:0.82rem; width:100%;">
            <div style="margin-top:0.5rem;">
                <button class="btn-sm btn-green" onclick="updateApptStatus(${a.appointment_id}, 'Confirmed')">Confirm</button>
                <button class="btn-sm btn-blue" onclick="goToConsultForm(${a.appointment_id}, ${a.user_id}, '${a.formatted_date}', '${a.service_type}')">Log Visit</button>
                <button class="btn-sm btn-red" onclick="updateApptStatus(${a.appointment_id}, 'Cancelled')">Cancel</button>
            </div>
        `;

        listBox.innerHTML += `
            <div style="border:1px solid #ddd; padding:0.75rem; border-radius:6px; font-size:0.85rem;">
                <strong>${a.start_time.slice(0, 5)} - ${a.end_time.slice(0, 5)}</strong> | ${a.service_type}<br>
                Student: <strong>${a.user_firstname} ${a.user_lastname}</strong> ${allergy}<br>
                ${a.booking_notes ? `Student Note: <em>${a.booking_notes}</em><br>` : ''}
                Status: <strong>${a.status}</strong>
                ${controlsHTML}
            </div>
        `;
    });


};

window.deleteSchedule = async (scheduleId) => {
    await fetch(`/api/staff-schedules/${scheduleId}`, { method: 'DELETE' });
    loadAllData();
};

// Block / Mark Selected Date Unavailable
document.getElementById('blockDateForm').onsubmit = async (e) => {
    e.preventDefault();
    const res = await fetch('/api/staff-schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            admin_id: staff.id,
            schedule_date: selectedDateStr,
            start_time: document.getElementById('blockStart').value,
            end_time: document.getElementById('blockEnd').value,
            schedule_type: 'Unavailable',
            reason: document.getElementById('blockReason').value
        })
    });
    if (res.ok) {
        document.getElementById('blockReason').value = '';
        loadAllData();
    }
};

// Bulk Weekly Hours Modal (Generate & Clear Range)
document.getElementById('openBulkModalBtn').onclick = () => document.getElementById('bulkScheduleModal').classList.remove('hidden');
document.getElementById('closeBulkModalBtn').onclick = () => document.getElementById('bulkScheduleModal').classList.add('hidden');

document.getElementById('bulkScheduleForm').onsubmit = async (e) => {
    e.preventDefault();
    const checkedDays = Array.from(document.querySelectorAll('.day-checks input:checked')).map(cb => Number(cb.value));
    const start = new Date(document.getElementById('bulkStartDate').value);
    const end = new Date(document.getElementById('bulkEndDate').value);

    const matchingDates = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        if (checkedDays.includes(d.getDay())) {
            matchingDates.push(d.toLocaleDateString('en-CA'));
        }
    }

    const res = await fetch('/api/staff-schedules/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            admin_id: staff.id,
            dates: matchingDates,
            start_time: document.getElementById('bulkStartTime').value,
            end_time: document.getElementById('bulkEndTime').value
        })
    });
    const data = await res.json();
    if (res.ok) {
        alert(data.message);
        document.getElementById('bulkScheduleModal').classList.add('hidden');
        loadAllData();
    }
};

document.getElementById('clearRangeBtn').onclick = async () => {
    const start_date = document.getElementById('bulkStartDate').value;
    const end_date = document.getElementById('bulkEndDate').value;
    if (!start_date || !end_date) {
        alert('Please select From Date and To Date first.');
        return;
    }
    const res = await fetch('/api/staff-schedules/clear-range', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ admin_id: staff.id, start_date, end_date })
    });
    const data = await res.json();
    alert(data.message);
    document.getElementById('bulkScheduleModal').classList.add('hidden');
    loadAllData();
};

window.updateApptStatus = async (apptId, newStatus, inputId) => {
    const noteInput = inputId ? document.getElementById(inputId) : document.getElementById(`reqNote-${apptId}`);
    const reqNotes = noteInput ? noteInput.value : null;

    const res = await fetch(`/api/appointments/${apptId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus, requirement_notes: reqNotes })
    });
    if (!res.ok) {
        const err = await res.json();
        alert(err.error);
        return;
    }
    if (newStatus === 'Confirmed') {
        alert('Appointment confirmed and note saved!');
    }
    loadAllData();
};




window.goToConsultForm = (apptId, userId, dateStr, serviceType) => {
    switchTab('sec-records');
    applyAppointmentToForm(apptId, userId, dateStr, serviceType);
};

// Save Nurse Medical Record
// Save OR Update Nurse Medical Record
document.getElementById('nurseForm').onsubmit = async (e) => {
    e.preventDefault();

    // 1. If editing an existing record, call PUT /api/edit-record
    if (editingRecord && editingRecord.type === 'Medical') {
        const res = await fetch('/api/edit-record', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                type: 'Medical',
                record_id: editingRecord.id,
                admin_id: staff.id,
                consultation_type: document.getElementById('consultationType').value,
                blood_pressure: document.getElementById('bp').value,
                temperature: document.getElementById('temp').value,
                pulse_rate: document.getElementById('pulse').value,
                height_cm: document.getElementById('height').value,
                weight_kg: document.getElementById('weight').value,
                new_notes: document.getElementById('medDiagnosis').value,
                medication_given: document.getElementById('medGiven').value
            })
        });
        const data = await res.json();
        if (res.ok) {
            alert(data.message);
            editingRecord = null;
            document.getElementById('consultFormTitle').textContent = 'Log Medical Consultation (Nurse)';
            const apptDropdown = document.getElementById('medApptSelect');
            apptDropdown.classList.remove('hidden');
            apptDropdown.required = true;
            document.querySelector('#nurseForm button[type="submit"]').textContent = 'Save Medical Record';
            document.getElementById('nurseForm').reset();
            loadAllData();
        } else {
            alert(data.error);
        }
        return;
    }

    // 2. Otherwise save a brand-new medical record
    const res = await fetch('/api/medical-records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            appointment_id: document.getElementById('medApptId').value,
            user_id: document.getElementById('medUserId').value,
            admin_id: staff.id,
            visit_date: document.getElementById('medDate').value,
            consultation_type: document.getElementById('consultationType').value,
            blood_pressure: document.getElementById('bp').value,
            temperature: document.getElementById('temp').value,
            pulse_rate: document.getElementById('pulse').value,
            height_cm: document.getElementById('height').value,
            weight_kg: document.getElementById('weight').value,
            diagnosis_notes: document.getElementById('medDiagnosis').value,
            medication_given: document.getElementById('medGiven').value
        })
    });
    const data = await res.json();
    if (res.ok) {
        alert('Medical record saved!');
        document.getElementById('nurseForm').reset();
        loadAllData();
    } else {
        alert(data.error);
    }
};

// Save OR Update Dentist Dental Record
document.getElementById('dentistForm').onsubmit = async (e) => {
    e.preventDefault();

    // 1. If editing an existing dental record, call PUT /api/edit-record
    if (editingRecord && editingRecord.type === 'Dental') {
        const res = await fetch('/api/edit-record', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                type: 'Dental',
                record_id: editingRecord.id,
                admin_id: staff.id,
                procedure_type: document.getElementById('denProcedure').value,
                tooth_number: document.getElementById('toothNum').value,
                new_notes: document.getElementById('denNotes').value,
                medication_given: document.getElementById('denMeds').value
            })
        });
        const data = await res.json();
        if (res.ok) {
            alert(data.message);
            editingRecord = null;
            document.getElementById('consultFormTitle').textContent = 'Log Dental Procedure (Dentist)';
            const apptDropdown = document.getElementById('denApptSelect');
            apptDropdown.classList.remove('hidden');
            apptDropdown.required = true;
            document.querySelector('#dentistForm button[type="submit"]').textContent = 'Save Dental Record';
            document.getElementById('dentistForm').reset();
            loadAllData();
        } else {
            alert(data.error);
        }
        return;
    }

    // 2. Otherwise save a brand-new dental record
    const res = await fetch('/api/dental-records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            appointment_id: document.getElementById('denApptId').value,
            user_id: document.getElementById('denUserId').value,
            admin_id: staff.id,
            visit_date: document.getElementById('denDate').value,
            procedure_type: document.getElementById('denProcedure').value,
            tooth_number: document.getElementById('toothNum').value,
            dental_notes: document.getElementById('denNotes').value,
            medication_given: document.getElementById('denMeds').value,
            next_cleaning_due: document.getElementById('nextCleaningDue').value
        })
    });
    const data = await res.json();
    if (res.ok) {
        alert('Dental record saved!');
        document.getElementById('dentistForm').reset();
        loadAllData();
    } else {
        alert(data.error);
    }
};


// Render Clinical Records & Audit Logs
let editingRecord = null; // Stores { type, id } when editing an existing record

// Auto-compute BMI & flag abnormal vitals (Fever / High BP)
function analyzeVitals(m) {
    const flags = [];

    // 1. Automatic BMI Calculation (weight_kg / (height_m)^2)
    const h = parseFloat(m.height_cm);
    const w = parseFloat(m.weight_kg);
    if (h > 0 && w > 0) {
        const bmi = (w / ((h / 100) ** 2)).toFixed(1);
        let category = 'Normal';
        if (bmi < 18.5) category = 'Underweight';
        else if (bmi >= 25 && bmi < 30) category = 'Overweight';
        else if (bmi >= 30) category = 'Obese';
        flags.push(`BMI: ${bmi} (${category})`);
    }

    // 2. Fever Check (>= 37.8°C)
    const temp = parseFloat(m.temperature);
    if (temp >= 37.8) {
        flags.push(`<span style="color:#b52a37; font-weight:bold;">⚠️ Fever (${temp}°C)</span>`);
    }

    // 3. High Blood Pressure Check (>= 140/90)
    if (m.blood_pressure && m.blood_pressure.includes('/')) {
        const [sys, dia] = m.blood_pressure.split('/').map(Number);
        if (sys >= 140 || dia >= 90) {
            flags.push(`<span style="color:#b52a37; font-weight:bold;">⚠️ High BP (${m.blood_pressure})</span>`);
        }
    }

    return flags.length ? ` <br><small>${flags.join(' | ')}</small>` : '';
}


function renderRecordsAndLogs(overview) {
    const recBody = document.getElementById('recordsBody');
    recBody.innerHTML = '';
    if (staff.role === 'Nurse') {
        overview.medical.forEach(m => {
            const vitals = [];
            if (m.blood_pressure) vitals.push(`BP: ${m.blood_pressure}`);
            if (m.temperature) vitals.push(`Temp: ${m.temperature}`);
            if (m.pulse_rate) vitals.push(`Pulse: ${m.pulse_rate}`);
            if (m.height_cm) vitals.push(`Height: ${m.height_cm}`);
            if (m.weight_kg) vitals.push(`Weight: ${m.weight_kg}`);
            const summary = `${vitals.length ? `[${vitals.join(', ')}] ` : ''}${m.diagnosis_notes}${analyzeVitals(m)}`;
            const rowData = encodeURIComponent(JSON.stringify(m));
            const fullName = `${m.user_firstname} ${m.user_lastname}`;
            const progYear = `${m.program || 'PUP'} (${m.year_level || ''})`;
            recBody.innerHTML += `
                <tr>
                    <td>${fullName}</td>
                    <td>${progYear}</td>
                    <td>${m.formatted_date}</td>
                    <td><strong>${m.consultation_type || 'General Consultation'}</strong></td>
                    <td>${summary}</td>
                    <td style="display:flex; gap:4px; flex-wrap:wrap;">
                        <button class="btn-sm btn-blue" onclick="startEditRecord('Medical', '${rowData}')">Edit</button>
                        <button class="btn-sm btn-green" onclick="printClinicSlip('${fullName.replace(/'/g, "\\'")}', '${m.pup_id_number}', '${progYear}', '${m.formatted_date}', '${m.consultation_type || 'General Consultation'}', '${(m.diagnosis_notes || '').replace(/'/g, "\\'")}', '${staff.name.replace(/'/g, "\\'")}')">Print Slip</button>
                    </td>
                </tr>
            `;
        });
    } else {
        overview.dental.forEach(d => {
            const proc = `${d.procedure_type}${d.tooth_number ? ` (Tooth #${d.tooth_number})` : ''}`;
            const rowData = encodeURIComponent(JSON.stringify(d));
            const fullName = `${d.user_firstname} ${d.user_lastname}`;
            const progYear = `${d.program || 'PUP'} (${d.year_level || ''})`;
            recBody.innerHTML += `
                <tr>
                    <td>${fullName}</td>
                    <td>${progYear}</td>
                    <td>${d.formatted_date}</td>
                    <td><strong>${proc}</strong></td>
                    <td>${d.dental_notes}</td>
                    <td style="display:flex; gap:4px; flex-wrap:wrap;">
                        <button class="btn-sm btn-blue" onclick="startEditRecord('Dental', '${rowData}')">Edit</button>
                        <button class="btn-sm btn-green" onclick="printClinicSlip('${fullName.replace(/'/g, "\\'")}', '${d.pup_id_number}', '${progYear}', '${d.formatted_date}', '${proc}', '${(d.dental_notes || '').replace(/'/g, "\\'")}', '${staff.name.replace(/'/g, "\\'")}')">Print Slip</button>
                    </td>
                </tr>
            `;
        });
    }
    const auditBody = document.getElementById('auditTableBody');
    auditBody.innerHTML = overview.auditLogs.length ? '' : '<tr><td colspan="4">No record edits logged yet.</td></tr>';
    overview.auditLogs.forEach(l => {
        auditBody.innerHTML += `<tr><td>#${l.log_id}</td><td>${l.old_notes}</td><td>Admin #${l.admin_id}</td><td>${new Date(l.changed_at).toLocaleString()}</td></tr>`;
    });
}


// Load an existing saved record into the form for full editing
window.startEditRecord = (type, encodedObj) => {
    const rec = JSON.parse(decodeURIComponent(encodedObj));
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (type === 'Medical') {
        editingRecord = { type: 'Medical', id: rec.medical_record_id };
        document.getElementById('consultFormTitle').textContent = `Editing Medical Record #${rec.medical_record_id} — ${rec.user_firstname} ${rec.user_lastname}`;
        const apptDropdown = document.getElementById('medApptSelect');
        apptDropdown.classList.add('hidden');
        apptDropdown.required = false;

        document.getElementById('medDate').value = rec.formatted_date;
        document.getElementById('consultationType').value = rec.consultation_type || 'General Consultation';
        document.getElementById('medDiagnosis').value = rec.diagnosis_notes || '';
        document.getElementById('medGiven').value = rec.medication_given || '';

        // Populate vitals and check matching boxes
        const vitalMap = { bp: rec.blood_pressure, temp: rec.temperature, pulse: rec.pulse_rate, height: rec.height_cm, weight: rec.weight_kg };
        document.querySelectorAll('.vital-toggle').forEach(cb => {
            const val = vitalMap[cb.dataset.target];
            cb.checked = Boolean(val);
            cb.onchange();
            document.getElementById(cb.dataset.target).value = val || '';
        });

        document.querySelector('#nurseForm button[type="submit"]').textContent = 'Update Medical Record';
    } else {
        editingRecord = { type: 'Dental', id: rec.dental_record_id };
        document.getElementById('consultFormTitle').textContent = `Editing Dental Record #${rec.dental_record_id} — ${rec.user_firstname} ${rec.user_lastname}`;
        const apptDropdown = document.getElementById('denApptSelect');
        apptDropdown.classList.add('hidden');
        apptDropdown.required = false;

        document.getElementById('denDate').value = rec.formatted_date;
        document.getElementById('denProcedure').value = rec.procedure_type;
        document.getElementById('toothNum').value = rec.tooth_number || '';
        document.getElementById('denNotes').value = rec.dental_notes || '';
        document.getElementById('denMeds').value = rec.medication_given || '';

        document.querySelector('#dentistForm button[type="submit"]').textContent = 'Update Dental Record';
    }
};


// Render Student Lookup Directory
function renderStudentDirectory() {
    const q = document.getElementById('studentSearchInput').value.toLowerCase();
    const prog = document.getElementById('studentProgramFilter')?.value || '';
    const yr = document.getElementById('studentYearFilter')?.value || '';

    const filtered = allStudents.filter(s => {
        const matchesText = `${s.user_firstname} ${s.user_lastname}`.toLowerCase().includes(q) ||
                            s.pup_id_number.toLowerCase().includes(q);
        const matchesProg = !prog || s.program === prog;
        const matchesYr = !yr || s.year_level === yr;
        return matchesText && matchesProg && matchesYr;
    });

    const tbody = document.getElementById('studentDirectoryBody');
    tbody.innerHTML = filtered.length ? '' : '<tr><td colspan="7">No matching students found.</td></tr>';
    filtered.forEach(s => {
        tbody.innerHTML += `
            <tr>
                <td>#${s.user_id}</td>
                <td>${s.pup_id_number}</td>
                <td><strong>${s.user_firstname} ${s.user_lastname}</strong></td>
                <td>${s.program || 'Unspecified'} — ${s.year_level || ''}</td>
                <td>${s.blood_type || '-'}</td>
                <td>${s.allergies || 'None'}</td>
                <td>${s.emergency_contact_fullname || '-'} (${s.emergency_contact_number || '-'})</td>
            </tr>
        `;
    });
}




document.getElementById('studentSearchInput').oninput = renderStudentDirectory;

window.editNote = async (type, recordId, oldText) => {
    const updated = prompt('Edit clinical notes (previous data will be backed up in Audit Logs):', oldText);
    if (updated !== null && updated !== oldText) {
        const res = await fetch('/api/edit-record', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type, record_id: recordId, admin_id: staff.id, new_notes: updated })
        });
        const data = await res.json();
        alert(data.message);
        loadAllData();
    }
};

window.filterClinicalRecords = () => {
    const query = (document.getElementById('recordStudentFilter')?.value || '').toLowerCase().trim();
    const prog = (document.getElementById('recordProgramFilter')?.value || '').toLowerCase();
    const yr = (document.getElementById('recordYearFilter')?.value || '').toLowerCase();
    const tbody = document.getElementById('recordsBody');
    if (!tbody) return;

    tbody.querySelectorAll('tr').forEach(row => {
        const rowText = row.textContent.toLowerCase();
        const progCell = (row.cells[1]?.textContent || '').toLowerCase();
        const matchQuery = !query || rowText.includes(query);
        const matchProg = !prog || progCell.includes(prog);
        const matchYr = !yr || progCell.includes(yr);
        row.style.display = (matchQuery && matchProg && matchYr) ? '' : 'none';
    });
};

window.filterCaseTrends = () => {
    const tbody = document.getElementById('trendsBody');
    const monthSelect = document.getElementById('trendMonthFilter');
    const catSelect = document.getElementById('trendCategoryFilter');
    const progSelect = document.getElementById('trendProgramFilter');
    if (!tbody || !monthSelect || !catSelect) return;

    const rows = Array.from(tbody.querySelectorAll('tr'));

    if (monthSelect.options.length === 1 && rows.length > 0) {
        const months = [...new Set(rows.map(r => r.cells[0]?.textContent.trim()).filter(Boolean))];
        months.forEach(m => { monthSelect.innerHTML += `<option value="${m}">${m}</option>`; });
    }
    if (progSelect && progSelect.options.length === 1 && rows.length > 0) {
        const progs = [...new Set(rows.map(r => r.cells[2]?.textContent.trim()).filter(Boolean))];
        progs.forEach(p => { progSelect.innerHTML += `<option value="${p}">${p}</option>`; });
    }

    const selectedMonth = monthSelect.value;
    const selectedCat = catSelect.value.toLowerCase();
    const selectedProg = progSelect ? progSelect.value : '';

    rows.forEach(row => {
        const rowMonth = row.cells[0]?.textContent.trim() || '';
        const rowCat = (row.cells[1]?.textContent || '').toLowerCase();
        const rowProg = row.cells[2]?.textContent.trim() || '';
        const matchMonth = !selectedMonth || rowMonth === selectedMonth;
        const matchCat = !selectedCat || rowCat.includes(selectedCat);
        const matchProg = !selectedProg || rowProg === selectedProg;
        row.style.display = (matchMonth && matchCat && matchProg) ? '' : 'none';
    });
};


window.printClinicSlip = (studentName, pupId, programYear, visitDate, serviceName, notes, staffName) => {
    const win = window.open('', '_blank', 'width=700,height=650');
    win.document.write(`
        <html><head><title>PUP Clinic Slip - ${studentName}</title>
        <style>
            body { font-family: 'Times New Roman', serif; padding: 40px; color: #111; }
            .header { text-align: center; border-bottom: 2px solid #800000; padding-bottom: 12px; margin-bottom: 24px; }
            .header h2 { margin: 0; color: #800000; font-size: 18px; }
            .header p { margin: 3px 0; font-size: 13px; }
            .title { text-align: center; font-weight: bold; font-size: 16px; letter-spacing: 1px; margin: 20px 0; text-decoration: underline; }
            .content { line-height: 1.8; font-size: 15px; }
            .sig { margin-top: 50px; text-align: right; }
            @media print { button { display: none; } }
        </style></head><body>
        <div class="header">
            <p>Republic of the Philippines</p>
            <h2>POLYTECHNIC UNIVERSITY OF THE PHILIPPINES</h2>
            <p>Lopez, Quezon Branch — Medical and Dental Services</p>
        </div>
        <div class="title">CLINIC CONSULTATION / EXCUSE SLIP</div>
        <div class="content">
            <p><strong>Date Issued:</strong> ${visitDate}</p>
            <p>This is to certify that <strong>${studentName}</strong> (Student ID: <strong>${pupId}</strong>), enrolled under <strong>${programYear || 'PUP Lopez'}</strong>, was seen and evaluated at the PUP Lopez Campus Clinic.</p>
            <p><strong>Service / Assessment:</strong> ${serviceName}</p>
            <p><strong>Clinical Remarks / Findings:</strong> ${notes || 'Evaluated and managed at the clinic.'}</p>
            <p>This slip is issued upon the student's request for academic/attendance reference.</p>
        </div>
        <div class="sig">
            <strong>${staffName}</strong><br>
            Attending Clinic Personnel<br>
            PUP Lopez Medical & Dental Clinic
        </div>
        <br><button onclick="window.print()" style="padding:8px 16px; background:#800000; color:white; border:none; cursor:pointer;">Print / Save as PDF</button>
        </body></html>
    `);
    win.document.close();
};

window.updateClearance = async (userId, category, statusVal) => {
    const body = category === 'medical' ? { medical_clearance: statusVal } : { dental_clearance: statusVal };
    const res = await fetch(`/api/student-clearance/${userId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    if (res.ok) {
        alert(`${category === 'medical' ? 'Medical' : 'Dental'} clearance updated to ${statusVal}!`);
        loadAllData();
    }
};

// Export any visible HTML table to a clean CSV/Excel file
window.exportTableToCSV = (tableId, filename) => {
    const table = document.getElementById(tableId);
    if (!table) return;

    const rows = Array.from(table.querySelectorAll('tr')).filter(r => r.style.display !== 'none');
    const csvLines = rows.map(row => {
        const cells = Array.from(row.querySelectorAll('th, td'));
        // Exclude the last "Action" column if this is the Saved Clinical Records table
        const validCells = tableId === 'recordsTable' ? cells.slice(0, -1) : cells;
        return validCells.map(cell => {
            const cleanText = cell.innerText.replace(/\s+/g, ' ').trim().replace(/"/g, '""');
            return `"${cleanText}"`;
        }).join(',');
    });

    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
};

async function loadAdminAnnouncements() {
    const listEl = document.getElementById('adminAnnouncementsList');
    if (!listEl) return;
    const res = await fetch('/api/announcements');
    const anns = await res.json();
    listEl.innerHTML = anns.length
        ? anns.map(a => `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:0.65rem 0.85rem; border:1px solid #e6e6e6; border-left:4px solid #800000; border-radius:6px; margin-bottom:0.5rem;">
                <div>
                    <span class="status-pill status-Pending">${a.tag}</span>
                    <strong style="margin-left:6px;">${a.title}</strong>
                    <p style="font-size:0.85rem; color:#444; margin:4px 0 0 0;">${a.message}</p>
                </div>
                <button class="btn-sm btn-red" onclick="deleteAnnouncement(${a.announcement_id})">Delete</button>
            </div>
        `).join('')
        : '<div class="empty-state">No active clinic announcements.</div>';
}

window.deleteAnnouncement = async (id) => {
    await fetch(`/api/announcements/${id}`, { method: 'DELETE' });
    loadAdminAnnouncements();
};

const annForm = document.getElementById('announcementForm');
if (annForm) {
    annForm.onsubmit = async (e) => {
        e.preventDefault();
        const res = await fetch('/api/announcements', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                admin_id: staff.id,
                title: document.getElementById('annTitle').value,
                tag: document.getElementById('annTag').value,
                message: document.getElementById('annMessage').value
            })
        });
        if (res.ok) {
            annForm.reset();
            loadAdminAnnouncements();
        }
    };
}
loadAdminAnnouncements();

async function loadAdminNotifications() {
    const listEl = document.getElementById('adminNotifsList');
    if (!listEl) return;
    const res = await fetch(`/api/admin-notifications/${staff.id}`);
    const notifs = await res.json();

    const unread = notifs.filter(n => !n.is_read).length;
    const badge = document.getElementById('adminNotifBadge');
    if (badge) {
        if (unread > 0) {
            badge.textContent = unread;
            badge.classList.remove('hidden');
        } else {
            badge.classList.add('hidden');
        }
    }

    listEl.innerHTML = notifs.length
        ? notifs.map(n => `
            <div class="notif-item ${n.is_read ? '' : 'unread'}">
                <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                    <strong style="color:#800000;">${n.title}</strong>
                    <small style="color:#777;">${new Date(n.created_at).toLocaleString()}</small>
                </div>
                <p style="font-size:0.88rem; color:#333; margin:0;">${n.message}</p>
            </div>
        `).join('')
        : '<div class="empty-state">No booking notifications yet.</div>';
}

const adminMarkReadBtn = document.getElementById('adminMarkReadBtn');
if (adminMarkReadBtn) {
    adminMarkReadBtn.onclick = async () => {
        await fetch(`/api/admin-notifications/read/${staff.id}`, { method: 'PUT' });
        loadAdminNotifications();
    };
}
loadAdminNotifications();



loadAllData();

