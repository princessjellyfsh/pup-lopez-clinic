require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const pool = process.env.DATABASE_URL
    ? new Pool({
        connectionString: process.env.DATABASE_URL,
        ssl: { rejectUnauthorized: false }
    })
    : new Pool({
        user: process.env.DB_USER,
        host: process.env.DB_HOST,
        database: process.env.DB_NAME,
        password: process.env.DB_PASSWORD,
        port: process.env.DB_PORT,
    });


// 1. Test DB Connection
app.get('/api/test-db', async (req, res) => {
    try {
        const result = await pool.query('SELECT NOW()');
        res.json({ message: 'Connected to PUP Clinic DB!', time: result.rows[0] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 2. Student Registration
app.post('/api/register', async (req, res) => {
    const {
        pup_id_number, user_firstname, user_midname, user_lastname,
        program, year_level, blood_type,
        user_email, password, allergies, emergency_contact_fullname, emergency_contact_number
    } = req.body;
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await pool.query(`
            INSERT INTO dbo_users (
                pup_id_number, user_firstname, user_midname, user_lastname,
                program, year_level, blood_type,
                user_email, password_hash, allergies, emergency_contact_fullname, emergency_contact_number
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
            RETURNING user_id, pup_id_number, user_firstname, user_lastname, program, year_level, user_email;
        `, [
            pup_id_number, user_firstname, user_midname || null, user_lastname,
            program || 'Unspecified', year_level || '1st Year', blood_type || null,
            user_email, hashedPassword, allergies || null,
            emergency_contact_fullname || null, emergency_contact_number || null
        ]);
        res.status(201).json({ message: 'Student registered successfully!', user: result.rows[0] });
    } catch (err) {
        if (err.code === '23505') {
            if (err.constraint && err.constraint.includes('pup_id')) {
                return res.status(400).json({ error: 'This PUP Student ID is already registered.' });
            }
            if (err.constraint && err.constraint.includes('email')) {
                return res.status(400).json({ error: 'This Email is already registered.' });
            }
            return res.status(400).json({ error: 'An account with these details already exists.' });
        }
        res.status(400).json({ error: err.message });
    }
});


// 3. Login (Students + Clinic Admins with Clear Error Messages)
app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;
    try {
        const adminRes = await pool.query('SELECT * FROM dbo_admin WHERE admin_email = $1', [email]);
        if (adminRes.rows.length > 0) {
            const admin = adminRes.rows[0];
            const valid = await bcrypt.compare(password, admin.password_hash);
            if (!valid) return res.status(401).json({ error: 'Incorrect password. Please try again.' });

            return res.json({
                role: admin.admin_role,
                id: admin.admin_id,
                name: `${admin.admin_firstname} ${admin.admin_lastname}`
            });
        }

        const userRes = await pool.query('SELECT * FROM dbo_users WHERE user_email = $1', [email]);
        if (userRes.rows.length > 0) {
            const student = userRes.rows[0];
            const valid = await bcrypt.compare(password, student.password_hash);
            if (!valid) return res.status(401).json({ error: 'Incorrect password. Please try again.' });

            return res.json({
                role: 'Student',
                id: student.user_id,
                name: `${student.user_firstname} ${student.user_lastname}`
            });
        }

        res.status(404).json({ error: 'No account exists with that email address.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 4. Get All Staff Schedules
app.get('/api/staff-schedules', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT s.schedule_id, s.admin_id, a.admin_role, a.admin_firstname, a.admin_lastname,
                   TO_CHAR(s.schedule_date, 'YYYY-MM-DD') AS schedule_date,
                   s.start_time, s.end_time, s.schedule_type, s.reason
            FROM dbo_staff_schedules s
            JOIN dbo_admin a ON s.admin_id = a.admin_id
            ORDER BY s.schedule_date ASC, s.start_time ASC;
        `);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 5. Get Open 1-Hour Time Slots for a Specific Staff Member & Date
app.get('/api/available-slots', async (req, res) => {
    const { admin_id, date } = req.query;
    try {
        const schedRes = await pool.query(`
            SELECT * FROM dbo_staff_schedules
            WHERE admin_id = $1 AND schedule_date = $2;
        `, [admin_id, date]);

        const avail = schedRes.rows.find(s => s.schedule_type === 'Available');
        if (!avail) return res.json([]);

        const unavailBlocks = schedRes.rows.filter(s => s.schedule_type === 'Unavailable');
        const apptRes = await pool.query(`
            SELECT start_time, end_time FROM dbo_appointments
            WHERE admin_id = $1 AND appointment_date = $2 AND status IN ('Pending', 'Confirmed');
        `, [admin_id, date]);

        const startHour = parseInt(avail.start_time.split(':')[0], 10);
        const endHour = parseInt(avail.end_time.split(':')[0], 10);
        const slots = [];

        for (let h = startHour; h < endHour; h++) {
            const slotStart = `${String(h).padStart(2, '0')}:00:00`;
            const slotEnd = `${String(h + 1).padStart(2, '0')}:00:00`;

            const isBlocked = unavailBlocks.some(b => slotStart < b.end_time && slotEnd > b.start_time);
            const isBooked = apptRes.rows.some(a => slotStart < a.end_time && slotEnd > a.start_time);

            slots.push({
                start_time: slotStart.slice(0, 5),
                end_time: slotEnd.slice(0, 5),
                available: !isBlocked && !isBooked
            });
        }
        res.json(slots);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 6. Book Appointment (Protected by PostgreSQL Triggers)
app.post('/api/appointments', async (req, res) => {
    const { user_id, admin_id, service_type, appointment_date, start_time, end_time, booking_notes } = req.body;
    try {
        const result = await pool.query(`
            INSERT INTO dbo_appointments (user_id, admin_id, service_type, appointment_date, start_time, end_time, booking_notes)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING *;
        `, [user_id, admin_id, service_type, appointment_date, start_time, end_time, booking_notes || null]);
        res.status(201).json({ message: 'Appointment booked!', appointment: result.rows[0] });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// 7. Student Cancel or Reschedule Own Appointment
app.put('/api/student-appointments/:id', async (req, res) => {
    const { status, appointment_date, start_time, end_time } = req.body;
    try {
        if (status === 'Cancelled') {
            await pool.query(`UPDATE dbo_appointments SET status = 'Cancelled' WHERE appointment_id = $1`, [req.params.id]);
            return res.json({ message: 'Appointment cancelled.' });
        }
        await pool.query(`
            UPDATE dbo_appointments
            SET appointment_date = $1, start_time = $2, end_time = $3, status = 'Pending'
            WHERE appointment_id = $4;
        `, [appointment_date, start_time, end_time, req.params.id]);
        res.json({ message: 'Appointment rescheduled!' });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// 8. Student Records (Appointments + Medical + Dental)
app.get('/api/student-records/:userId', async (req, res) => {
    const { userId } = req.params;
    try {
        const appointments = await pool.query(`
            SELECT a.*, ad.admin_role, ad.admin_firstname, ad.admin_lastname,
                   TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS formatted_date
            FROM dbo_appointments a
            JOIN dbo_admin ad ON a.admin_id = ad.admin_id
            WHERE a.user_id = $1
            ORDER BY a.appointment_date DESC, a.start_time DESC;
        `, [userId]);

        const medical = await pool.query(`
            SELECT m.*, TO_CHAR(m.visit_date, 'YYYY-MM-DD') AS formatted_date, ad.admin_lastname
            FROM dbo_medical_records m
            JOIN dbo_admin ad ON m.admin_id = ad.admin_id
            WHERE m.user_id = $1 AND m.deleted_at IS NULL
            ORDER BY m.visit_date DESC;
        `, [userId]);

        const dental = await pool.query(`
            SELECT d.*, TO_CHAR(d.visit_date, 'YYYY-MM-DD') AS formatted_date,
                   TO_CHAR(d.next_cleaning_due, 'YYYY-MM-DD') AS formatted_due, ad.admin_lastname
            FROM dbo_dental_records d
            JOIN dbo_admin ad ON d.admin_id = ad.admin_id
            WHERE d.user_id = $1 AND d.deleted_at IS NULL
            ORDER BY d.visit_date DESC;
        `, [userId]);

        const profile = await pool.query(`
            SELECT pup_id_number, program, year_level, blood_type, allergies,
                   emergency_contact_fullname, emergency_contact_number
            FROM dbo_users WHERE user_id = $1;
        `, [userId]);

        res.json({ profile: profile.rows[0], appointments: appointments.rows, medical: medical.rows, dental: dental.rows });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Update Student Emergency & Allergy Profile
app.put('/api/student-profile/:userId', async (req, res) => {
    const { blood_type, allergies, emergency_contact_fullname, emergency_contact_number } = req.body;
    try {
        const result = await pool.query(`
            UPDATE dbo_users
            SET blood_type = $1,
                allergies = $2,
                emergency_contact_fullname = $3,
                emergency_contact_number = $4
            WHERE user_id = $5
            RETURNING blood_type, allergies, emergency_contact_fullname, emergency_contact_number;
        `, [
            blood_type || null,
            allergies || null,
            emergency_contact_fullname || null,
            emergency_contact_number || null,
            req.params.userId
        ]);
        res.json({ message: 'Health & emergency profile updated!', profile: result.rows[0] });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});


// 9. Staff Schedule Management (Single, Bulk & Delete)
app.post('/api/staff-schedules', async (req, res) => {
    const { admin_id, schedule_date, start_time, end_time, schedule_type, reason } = req.body;
    try {
        const result = await pool.query(`
            INSERT INTO dbo_staff_schedules (admin_id, schedule_date, start_time, end_time, schedule_type, reason)
            VALUES ($1, $2, $3, $4, $5, $6) RETURNING *;
        `, [admin_id, schedule_date, start_time, end_time, schedule_type, reason || null]);
        res.status(201).json(result.rows[0]);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.post('/api/staff-schedules/bulk', async (req, res) => {
    const { admin_id, dates, start_time, end_time } = req.body;
    try {
        for (const dateStr of dates) {
            await pool.query(`
                INSERT INTO dbo_staff_schedules (admin_id, schedule_date, start_time, end_time, schedule_type)
                VALUES ($1, $2, $3, $4, 'Available');
            `, [admin_id, dateStr, start_time, end_time]);
        }
        res.status(201).json({ message: `${dates.length} shift dates added successfully!` });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.delete('/api/staff-schedules/clear-range', async (req, res) => {
    const { admin_id, start_date, end_date } = req.body;
    try {
        const result = await pool.query(`
            DELETE FROM dbo_staff_schedules
            WHERE admin_id = $1 AND schedule_type = 'Available' AND schedule_date BETWEEN $2 AND $3;
        `, [admin_id, start_date, end_date]);
        res.json({ message: `Removed ${result.rowCount} available shift(s).` });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.delete('/api/staff-schedules/:id', async (req, res) => {
    try {
        await pool.query('DELETE FROM dbo_staff_schedules WHERE schedule_id = $1', [req.params.id]);
        res.json({ message: 'Schedule entry removed!' });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// 10. Admin Appointments & Status Update
app.get('/api/admin-appointments/:adminId', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT a.*, TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS formatted_date,
                   u.pup_id_number, u.user_firstname, u.user_lastname, u.allergies
            FROM dbo_appointments a
            JOIN dbo_users u ON a.user_id = u.user_id
            WHERE a.admin_id = $1
            ORDER BY a.appointment_date ASC, a.start_time ASC;
        `, [req.params.adminId]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/appointments/:id', async (req, res) => {
    const { status, requirement_notes } = req.body;
    try {
        const result = await pool.query(`
            UPDATE dbo_appointments
            SET status = $1,
                requirement_notes = COALESCE($2, requirement_notes)
            WHERE appointment_id = $3
            RETURNING *;
        `, [status, requirement_notes ?? null, req.params.id]);
        res.json(result.rows[0]);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// 11. Save Medical & Dental Records (Auto-completes linked appointment)
app.post('/api/medical-records', async (req, res) => {
    const { appointment_id, user_id, admin_id, visit_date, consultation_type, blood_pressure, temperature, pulse_rate, height_cm, weight_kg, diagnosis_notes, medication_given } = req.body;
    try {
        const result = await pool.query(`
            INSERT INTO dbo_medical_records (
                appointment_id, user_id, admin_id, visit_date, consultation_type,
                blood_pressure, temperature, pulse_rate, height_cm, weight_kg, diagnosis_notes, medication_given
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *;
        `, [appointment_id || null, user_id, admin_id, visit_date, consultation_type || 'General Consultation', blood_pressure || null, temperature || null, pulse_rate || null, height_cm || null, weight_kg || null, diagnosis_notes, medication_given || null]);
        if (appointment_id) {
            await pool.query(`UPDATE dbo_appointments SET status = 'Completed' WHERE appointment_id = $1`, [appointment_id]);
        }
        res.status(201).json(result.rows[0]);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.post('/api/dental-records', async (req, res) => {
    const { appointment_id, user_id, admin_id, visit_date, procedure_type, tooth_number, dental_notes, medication_given, next_cleaning_due } = req.body;
    try {
        const result = await pool.query(`
            INSERT INTO dbo_dental_records (appointment_id, user_id, admin_id, visit_date, procedure_type, tooth_number, dental_notes, medication_given, next_cleaning_due)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *;
        `, [appointment_id || null, user_id, admin_id, visit_date, procedure_type, tooth_number || null, dental_notes, medication_given || null, next_cleaning_due || null]);
        if (appointment_id) {
            await pool.query(`UPDATE dbo_appointments SET status = 'Completed' WHERE appointment_id = $1`, [appointment_id]);
        }
        res.status(201).json(result.rows[0]);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});


// 12. Admin Overview, Student Lookup & Audit Logs
app.get('/api/admin-overview', async (req, res) => {
    try {
        const medical = await pool.query(`
            SELECT m.*, TO_CHAR(m.visit_date, 'YYYY-MM-DD') AS formatted_date,
                   u.user_firstname, u.user_lastname, u.pup_id_number, u.program, u.year_level
            FROM dbo_medical_records m JOIN dbo_users u ON m.user_id = u.user_id
            WHERE m.deleted_at IS NULL ORDER BY m.visit_date DESC;
        `);
        const dental = await pool.query(`
            SELECT d.*, TO_CHAR(d.visit_date, 'YYYY-MM-DD') AS formatted_date,
                   u.user_firstname, u.user_lastname, u.pup_id_number, u.program, u.year_level
            FROM dbo_dental_records d JOIN dbo_users u ON d.user_id = u.user_id
            WHERE d.deleted_at IS NULL ORDER BY d.visit_date DESC;
        `);
        const trends = await pool.query('SELECT * FROM vw_clinic_case_trends;');
        const medLogs = await pool.query('SELECT * FROM dbo_medical_audit_logs ORDER BY changed_at DESC;');
        const denLogs = await pool.query('SELECT * FROM dbo_dental_audit_logs ORDER BY changed_at DESC;');
        const students = await pool.query(`
            SELECT user_id, pup_id_number, user_firstname, user_lastname, program, year_level, blood_type,
                   medical_clearance, dental_clearance, user_email, allergies,
                   emergency_contact_fullname, emergency_contact_number
            FROM dbo_users ORDER BY user_lastname ASC;
        `);
        res.json({
            medical: medical.rows,
            dental: dental.rows,
            trends: trends.rows,
            auditLogs: [...medLogs.rows, ...denLogs.rows],
            students: students.rows
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/edit-record', async (req, res) => {
    const { type, record_id, admin_id, new_notes } = req.body;
    try {
        if (type === 'Medical') {
            await pool.query('UPDATE dbo_medical_records SET diagnosis_notes = $1, admin_id = $2 WHERE medical_record_id = $3', [new_notes, admin_id, record_id]);
        } else {
            await pool.query('UPDATE dbo_dental_records SET dental_notes = $1, admin_id = $2 WHERE dental_record_id = $3', [new_notes, admin_id, record_id]);
        }
        res.json({ message: 'Record updated and backed up to audit logs!' });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.put('/api/student-clearance/:userId', async (req, res) => {
    const { medical_clearance, dental_clearance } = req.body;
    try {
        await pool.query(`
            UPDATE dbo_users
            SET medical_clearance = COALESCE($1, medical_clearance),
                dental_clearance = COALESCE($2, dental_clearance)
            WHERE user_id = $3;
        `, [medical_clearance || null, dental_clearance || null, req.params.userId]);
        res.json({ message: 'Clearance status updated!' });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// Update Full Student Profile (Academic + Medical/Emergency, no section)
app.put('/api/student-profile/:userId', async (req, res) => {
    const { program, year_level, blood_type, allergies, emergency_contact_fullname, emergency_contact_number } = req.body;
    try {
        const result = await pool.query(`
            UPDATE dbo_users
            SET program = COALESCE($1, program),
                year_level = COALESCE($2, year_level),
                blood_type = $3,
                allergies = $4,
                emergency_contact_fullname = $5,
                emergency_contact_number = $6
            WHERE user_id = $7
            RETURNING pup_id_number, program, year_level, blood_type, allergies, emergency_contact_fullname, emergency_contact_number;
        `, [
            program || 'Unspecified',
            year_level || '1st Year',
            blood_type || null,
            allergies || null,
            emergency_contact_fullname || null,
            emergency_contact_number || null,
            req.params.userId
        ]);
        res.json({ message: 'Academic and medical profile updated!', profile: result.rows[0] });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// Get Student Notifications + Clinic Announcements
app.get('/api/student-notifications/:userId', async (req, res) => {
    try {
        const notifs = await pool.query(`
            SELECT * FROM dbo_notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20;
        `, [req.params.userId]);
        const announcements = await pool.query(`
            SELECT an.*, ad.admin_firstname, ad.admin_lastname, ad.admin_role
            FROM dbo_announcements an
            JOIN dbo_admin ad ON an.admin_id = ad.admin_id
            ORDER BY an.created_at DESC LIMIT 10;
        `);
        res.json({ notifications: notifs.rows, announcements: announcements.rows });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Mark Student Notifications as Read
app.put('/api/student-notifications/read/:userId', async (req, res) => {
    try {
        await pool.query('UPDATE dbo_notifications SET is_read = TRUE WHERE user_id = $1;', [req.params.userId]);
        res.json({ message: 'Notifications marked as read.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Staff Post or Delete Clinic Announcements
app.get('/api/announcements', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT an.*, ad.admin_firstname, ad.admin_lastname, ad.admin_role
            FROM dbo_announcements an JOIN dbo_admin ad ON an.admin_id = ad.admin_id
            ORDER BY an.created_at DESC;
        `);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/announcements', async (req, res) => {
    const { admin_id, title, message, tag } = req.body;
    try {
        const result = await pool.query(`
            INSERT INTO dbo_announcements (admin_id, title, message, tag)
            VALUES ($1, $2, $3, $4) RETURNING *;
        `, [admin_id, title, message, tag || 'General Advisory']);
        res.status(201).json(result.rows[0]);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.delete('/api/announcements/:id', async (req, res) => {
    try {
        await pool.query('DELETE FROM dbo_announcements WHERE announcement_id = $1;', [req.params.id]);
        res.json({ message: 'Announcement removed.' });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// Get & Mark Read Admin Notifications
app.get('/api/admin-notifications/:adminId', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT * FROM dbo_admin_notifications
            WHERE admin_id = $1 ORDER BY created_at DESC LIMIT 20;
        `, [req.params.adminId]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/admin-notifications/read/:adminId', async (req, res) => {
    try {
        await pool.query('UPDATE dbo_admin_notifications SET is_read = TRUE WHERE admin_id = $1;', [req.params.adminId]);
        res.json({ message: 'Admin notifications marked as read.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


app.listen(process.env.PORT, () => {
    console.log(`Server running at http://localhost:${process.env.PORT}`);
});
