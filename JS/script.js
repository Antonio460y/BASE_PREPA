// ===================== CONFIGURACIÓN DE SUPABASE =====================
const SUPABASE_URL = 'https://xqsfcgwypmdbjeyklfqi.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_1mLVtnm9JLIkJ7fUgh1KgA_VvDo947j';
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Variables globales
let students = [];
let exams = [];
let editStudentId = null;
let editingExamId = null;
let charts = { avg: null, missing: null, examStatus: null };
let isLoading = false;

// -------------------- FUNCIONES DE AYUDA --------------------
function computeStats(grades) {
    let sum = 0, accredited = 0, missing = 0;
    for (let i = 0; i < 22; i++) {
        let val = grades[i];
        if (val !== null && val !== undefined && val !== "") {
            let num = Number(val);
            if (!isNaN(num)) {
                sum += num;
                accredited++;
            } else missing++;
        } else missing++;
    }
    let finalAvg = sum / 22;
    return { finalAvg: parseFloat(finalAvg.toFixed(2)), accredited, missing };
}

function getFullName(s) {
    return `${s.nombre} ${s.apellidoPaterno || ''} ${s.apellidoMaterno || ''}`.trim();
}

function gradesArrayToObject(grades) {
    const obj = {};
    for (let i = 0; i < 22; i++) {
        obj[`m${i+1}`] = (grades[i] !== null && grades[i] !== undefined && grades[i] !== "") ? Number(grades[i]) : null;
    }
    return obj;
}

function gradesObjectToArray(gradesObj) {
    if (!gradesObj) return Array(22).fill(null);
    const arr = [];
    for (let i = 1; i <= 22; i++) {
        let val = gradesObj[`m${i}`];
        arr.push(val !== null ? val : null);
    }
    return arr;
}

// -------------------- CRUD CON SUPABASE --------------------
async function loadAllData() {
    if (isLoading) return;
    isLoading = true;
    showLoading(true);
    try {
        await loadStudentsAndGrades();
        await loadExams();
        renderStudents();
        renderExams();
        updateAllCharts();
    } catch (error) {
        console.error("Error cargando datos:", error);
        alert("Error al cargar los datos desde Supabase. Asegúrate de haber creado las tablas.");
    } finally {
        showLoading(false);
        isLoading = false;
    }
}

async function loadStudentsAndGrades() {
    const { data: alumnos, error } = await supabaseClient
        .from('alumnos')
        .select('*, calificaciones(*)');
    if (error) throw new Error(`Error en alumnos: ${error.message}`);

    students = alumnos.map(alum => ({
        matricula: alum.matricula,
        nombre: alum.nombre,
        apellidoPaterno: alum.apellido_paterno || '',
        apellidoMaterno: alum.apellido_materno || '',
        centroComunitario: alum.centro_comunitario || '',
        fechaIngreso: alum.fecha_ingreso || '',
        fechaConclusion: alum.fecha_conclusion || '',
        grades: alum.calificaciones ? gradesObjectToArray(alum.calificaciones) : Array(22).fill(null)
    }));

    if (students.length === 0) {
        await insertInitialData();
        const { data: refreshed, error: err2 } = await supabaseClient
            .from('alumnos')
            .select('*, calificaciones(*)');
        if (err2) throw new Error(`Error refrescando: ${err2.message}`);
        students = refreshed.map(alum => ({
            matricula: alum.matricula,
            nombre: alum.nombre,
            apellidoPaterno: alum.apellido_paterno || '',
            apellidoMaterno: alum.apellido_materno || '',
            centroComunitario: alum.centro_comunitario || '',
            fechaIngreso: alum.fecha_ingreso || '',
            fechaConclusion: alum.fecha_conclusion || '',
            grades: alum.calificaciones ? gradesObjectToArray(alum.calificaciones) : Array(22).fill(null)
        }));
    }
}

async function loadExams() {
    const { data, error } = await supabaseClient.from('examenes').select('*');
    if (error) throw new Error(`Error en exámenes: ${error.message}`);
    exams = data.map(ex => ({
        id: ex.id,
        fechaSolicitud: ex.fecha_solicitud,
        matricula: ex.matricula,
        examenSolicitado: ex.examen_solicitado,
        quienPago: ex.quien_pago || '',
        tipoPago: ex.tipo_pago || '',
        monto: ex.monto || 0,
        estado: ex.estado
    }));
}

async function saveStudentToSupabase(studentData) {
    const { matricula, nombre, apellidoPaterno, apellidoMaterno, centroComunitario, fechaIngreso, fechaConclusion, grades } = studentData;

    const { error: errAlumno } = await supabaseClient
        .from('alumnos')
        .upsert({
            matricula,
            nombre,
            apellido_paterno: apellidoPaterno,
            apellido_materno: apellidoMaterno,
            centro_comunitario: centroComunitario,
            fecha_ingreso: fechaIngreso || null,
            fecha_conclusion: fechaConclusion || null
        }, { onConflict: 'matricula' });
    if (errAlumno) throw new Error(`Error guardando alumno: ${errAlumno.message}`);

    const gradesObj = gradesArrayToObject(grades);
    const { error: errGrades } = await supabaseClient
        .from('calificaciones')
        .upsert({ matricula, ...gradesObj }, { onConflict: 'matricula' });
    if (errGrades) throw new Error(`Error guardando calificaciones: ${errGrades.message}`);
}

async function deleteStudentFromSupabase(matricula) {
    const { error } = await supabaseClient.from('alumnos').delete().eq('matricula', matricula);
    if (error) throw new Error(`Error eliminando alumno: ${error.message}`);
}

async function saveExamToSupabase(exam) {
    const { error } = await supabaseClient
        .from('examenes')
        .upsert({
            id: exam.id || undefined,
            fecha_solicitud: exam.fechaSolicitud,
            matricula: exam.matricula,
            examen_solicitado: exam.examenSolicitado,
            quien_pago: exam.quienPago,
            tipo_pago: exam.tipoPago,
            monto: exam.monto,
            estado: exam.estado
        });
    if (error) throw new Error(`Error guardando examen: ${error.message}`);
}

async function deleteExamFromSupabase(id) {
    const { error } = await supabaseClient.from('examenes').delete().eq('id', id);
    if (error) throw new Error(`Error eliminando examen: ${error.message}`);
}

// Datos de ejemplo
async function insertInitialData() {
    // Verificar si ya existen datos
    const { count, error: countError } = await supabaseClient
        .from('alumnos')
        .select('*', { count: 'exact', head: true });
    if (countError) throw new Error(`Error verificando existencia: ${countError.message}`);
    if (count > 0) return;

    const datosIniciales = [
        { matricula: "245151", nombre: "PANCHO", apellidoPaterno: "LOPEZ", apellidoMaterno: "PACHECO", centro: "", ingreso: "", conclusion: "", grades: [10,10,10,7,10,10,10,10,10,10,10,10,10,10,10,10,10,10,10,5,10,10] },
        { matricula: "245152", nombre: "ANA", apellidoPaterno: "GARCIA", apellidoMaterno: "MARTINEZ", centro: "CENTRO COMUNITARIO NORTE", ingreso: "2025-08-15", conclusion: "", grades: [9,8,7,6,9,10,8,9,7,6,10,9,8,7,8,9,10,9,8,9,8,7] },
        { matricula: "245153", nombre: "LUIS", apellidoPaterno: "RAMIREZ", apellidoMaterno: "HERNANDEZ", centro: "CENTRO SUR", ingreso: "2025-01-20", conclusion: "", grades: [5,6,null,8,9,10,4,6,7,8,null,6,7,8,9,10,6,7,8,9,10,9] }
    ];
    for (const alum of datosIniciales) {
        await saveStudentToSupabase(alum);
    }
    const examenesIniciales = [
        { fechaSolicitud: "2026-06-03", matricula: "245151", examenSolicitado: "Examen extraordinario Matemáticas 5", quienPago: "", tipoPago: "", monto: 0, estado: "Pendiente" },
        { fechaSolicitud: "2026-05-20", matricula: "245152", examenSolicitado: "Química III", quienPago: "ANA GARCIA", tipoPago: "Transferencia", monto: 350, estado: "Pagado" }
    ];
    for (const exam of examenesIniciales) {
        await saveExamToSupabase(exam);
    }
}

// -------------------- RENDER TABLAS --------------------
function renderStudents() {
    const tbody = document.getElementById('studentsTbody');
    tbody.innerHTML = '';
    students.forEach((stu) => {
        const stats = computeStats(stu.grades);
        const fullName = getFullName(stu);
        const row = tbody.insertRow();
        row.insertCell(0).innerText = stu.matricula;
        row.insertCell(1).innerText = fullName;
        row.insertCell(2).innerText = stu.centroComunitario || '—';
        row.insertCell(3).innerHTML = `<strong>${stats.finalAvg}</strong>`;
        row.insertCell(4).innerText = stats.accredited;
        row.insertCell(5).innerText = stats.missing;
        const actions = row.insertCell(6);
        actions.innerHTML = `<button class="btn-secondary edit-student" data-mat="${stu.matricula}" style="margin-inline-end:6px;"><i class="fas fa-edit"></i> Editar</button>
                             <button class="btn-secondary btn-danger delete-student" data-mat="${stu.matricula}"><i class="fas fa-trash-alt"></i> Eliminar</button>`;
    });
    attachStudentEvents();
    updateAllCharts();
}

function attachStudentEvents() {
    document.querySelectorAll('.edit-student').forEach(btn => {
        btn.removeEventListener('click', handleEditStudent);
        btn.addEventListener('click', handleEditStudent);
    });
    document.querySelectorAll('.delete-student').forEach(btn => {
        btn.removeEventListener('click', handleDeleteStudent);
        btn.addEventListener('click', handleDeleteStudent);
    });
}
function handleEditStudent(e) { openStudentModal(e.currentTarget.getAttribute('data-mat')); }
async function handleDeleteStudent(e) {
    const mat = e.currentTarget.getAttribute('data-mat');
    if (confirm("¿Eliminar estudiante y todas sus solicitudes?")) {
        try {
            await deleteStudentFromSupabase(mat);
            await loadAllData();
        } catch (error) { alert(error.message); }
    }
}

function renderExams() {
    const tbody = document.getElementById('examsTbody');
    tbody.innerHTML = '';
    exams.forEach((exam) => {
        const student = students.find(s => s.matricula === exam.matricula);
        const studentName = student ? getFullName(student) : 'Desconocido';
        const row = tbody.insertRow();
        row.insertCell(0).innerText = exam.fechaSolicitud;
        row.insertCell(1).innerText = exam.matricula;
        row.insertCell(2).innerText = studentName;
        row.insertCell(3).innerText = exam.examenSolicitado;
        row.insertCell(4).innerText = exam.quienPago || '—';
        row.insertCell(5).innerText = exam.tipoPago || '—';
        row.insertCell(6).innerText = exam.monto ? `$${exam.monto}` : '—';
        let estadoClass = '';
        if (exam.estado === 'Pendiente') estadoClass = 'estado-pendiente';
        else if (exam.estado === 'Pagado') estadoClass = 'estado-pagado';
        else if (exam.estado === 'Validado') estadoClass = 'estado-validado';
        row.insertCell(7).innerHTML = `<span class="badge-status ${estadoClass}">${exam.estado}</span>`;
        const actions = row.insertCell(8);
        actions.innerHTML = `
            <button class="btn-secondary edit-exam" data-id="${exam.id}" style="margin-inline-end:6px;"><i class="fas fa-edit"></i> Editar</button>
            <button class="btn-secondary btn-danger delete-exam" data-id="${exam.id}"><i class="fas fa-trash-alt"></i> Eliminar</button>
        `;
    });
    attachExamEvents();
    updateAllCharts();
}

function attachExamEvents() {
    document.querySelectorAll('.edit-exam').forEach(btn => {
        btn.removeEventListener('click', handleEditExam);
        btn.addEventListener('click', handleEditExam);
    });
    document.querySelectorAll('.delete-exam').forEach(btn => {
        btn.removeEventListener('click', handleDeleteExam);
        btn.addEventListener('click', handleDeleteExam);
    });
}
function handleEditExam(e) {
    const id = parseInt(e.currentTarget.getAttribute('data-id'));
    openExamEditModal(id);
}
async function handleDeleteExam(e) {
    const id = parseInt(e.currentTarget.getAttribute('data-id'));
    if (confirm("Borrar solicitud?")) {
        try {
            await deleteExamFromSupabase(id);
            await loadAllData();
        } catch (error) { alert(error.message); }
    }
}

// -------------------- MODALES ALUMNO --------------------
function openStudentModal(matricula = null) {
    editStudentId = matricula;
    const isEdit = matricula !== null;
    document.getElementById('modalStudentTitle').innerText = isEdit ? "✏️ Editar alumno" : "➕ Nuevo alumno";
    document.getElementById('stuMatricula').value = '';
    document.getElementById('stuNombre').value = '';
    document.getElementById('stuPaterno').value = '';
    document.getElementById('stuMaterno').value = '';
    document.getElementById('stuCentro').value = '';
    document.getElementById('stuingreso').value = '';
    document.getElementById('stuconclusion').value = '';

    let gradesArray = Array(22).fill(null);
    if (isEdit) {
        const student = students.find(s => s.matricula === matricula);
        if (student) {
            document.getElementById('stuMatricula').value = student.matricula;
            document.getElementById('stuNombre').value = student.nombre;
            document.getElementById('stuPaterno').value = student.apellidoPaterno;
            document.getElementById('stuMaterno').value = student.apellidoMaterno;
            document.getElementById('stuCentro').value = student.centroComunitario;
            document.getElementById('stuingreso').value = student.fechaIngreso;
            document.getElementById('stuconclusion').value = student.fechaConclusion;
            gradesArray = [...student.grades];
        }
    }
    const container = document.getElementById('gradesGridContainer');
    container.innerHTML = '';
    for (let i = 1; i <= 22; i++) {
        const div = document.createElement('div'); div.className = 'grade-item';
        const label = document.createElement('label'); label.innerText = `Materia ${i}`;
        const input = document.createElement('input');
        input.type = 'number'; input.step = 'any'; input.min = '0'; input.max = '10'; input.placeholder = '0-10';
        input.value = (gradesArray[i-1] !== null && gradesArray[i-1] !== undefined) ? gradesArray[i-1] : '';
        div.appendChild(label); div.appendChild(input);
        container.appendChild(div);
    }
    document.getElementById('studentModal').style.display = 'flex';
}
function closeStudentModal() { document.getElementById('studentModal').style.display = 'none'; editStudentId = null; }
async function saveStudentFromModal(event) {
    event.preventDefault();
    const matricula = document.getElementById('stuMatricula').value.trim();
    if (!matricula) return alert("Matrícula requerida");
    if (editStudentId !== matricula && students.some(s => s.matricula === matricula)) {
        return alert("Ya existe un alumno con esa matrícula");
    }
    const nombre = document.getElementById('stuNombre').value.trim() || "Sin nombre";
    const apellidoPaterno = document.getElementById('stuPaterno').value.trim();
    const apellidoMaterno = document.getElementById('stuMaterno').value.trim();
    const centro = document.getElementById('stuCentro').value.trim();
    const ingreso = document.getElementById('stuingreso').value;
    const conclusion = document.getElementById('stuconclusion').value;

    const gradesInputs = document.querySelectorAll('#gradesGridContainer input');
    let newGrades = [];
    for (let i = 0; i < gradesInputs.length; i++) {
        let val = gradesInputs[i].value;
        if (val !== "") {
            let num = parseFloat(val);
            newGrades.push(isNaN(num) ? null : num);
        } else newGrades.push(null);
    }
    const studentData = { matricula, nombre, apellidoPaterno, apellidoMaterno, centroComunitario: centro, fechaIngreso: ingreso, fechaConclusion: conclusion, grades: newGrades };
    try {
        await saveStudentToSupabase(studentData);
        closeStudentModal();
        await loadAllData();
    } catch (error) { alert(error.message); }
}

// -------------------- MODALES EXAMEN (nuevo y editar) --------------------
function openExamModal() {
    document.getElementById('examMatricula').value = '';
    document.getElementById('examFecha').value = new Date().toISOString().slice(0,10);
    document.getElementById('examNombre').value = '';
    document.getElementById('examQuienPago').value = '';
    document.getElementById('examTipoPago').value = '';
    document.getElementById('examMonto').value = '';
    document.getElementById('examEstado').value = 'Pendiente';
    document.getElementById('examModal').style.display = 'flex';
}
function closeExamModal() { document.getElementById('examModal').style.display = 'none'; }
async function saveExamFromModal(event) {
    event.preventDefault();
    const matricula = document.getElementById('examMatricula').value.trim();
    if (!students.some(s => s.matricula === matricula)) return alert("Matrícula no existe. Registre primero al alumno.");
    const fecha = document.getElementById('examFecha').value;
    if (!fecha) return alert("Fecha requerida");
    const examenNombre = document.getElementById('examNombre').value.trim();
    if (!examenNombre) return alert("Nombre del examen requerido");
    const quienPago = document.getElementById('examQuienPago').value;
    const tipoPago = document.getElementById('examTipoPago').value;
    const monto = parseFloat(document.getElementById('examMonto').value) || 0;
    const estado = document.getElementById('examEstado').value;
    const newExam = { fechaSolicitud: fecha, matricula, examenSolicitado: examenNombre, quienPago, tipoPago, monto, estado };
    try {
        await saveExamToSupabase(newExam);
        closeExamModal();
        await loadAllData();
    } catch (error) { alert(error.message); }
}

function openExamEditModal(examId) {
    const exam = exams.find(e => e.id === examId);
    if (!exam) return;
    editingExamId = examId;
    document.getElementById('editExamMatricula').value = exam.matricula;
    document.getElementById('editExamFecha').value = exam.fechaSolicitud;
    document.getElementById('editExamNombre').value = exam.examenSolicitado;
    document.getElementById('editExamQuienPago').value = exam.quienPago || '';
    document.getElementById('editExamTipoPago').value = exam.tipoPago || '';
    document.getElementById('editExamMonto').value = exam.monto || '';
    document.getElementById('editExamEstado').value = exam.estado;
    document.getElementById('examEditModal').style.display = 'flex';
}
function closeExamEditModal() { document.getElementById('examEditModal').style.display = 'none'; editingExamId = null; }
async function saveExamEditFromModal(event) {
    event.preventDefault();
    const matricula = document.getElementById('editExamMatricula').value.trim();
    if (!students.some(s => s.matricula === matricula)) return alert("Matrícula no existe.");
    const fecha = document.getElementById('editExamFecha').value;
    if (!fecha) return alert("Fecha requerida");
    const examenNombre = document.getElementById('editExamNombre').value.trim();
    if (!examenNombre) return alert("Nombre del examen requerido");
    const quienPago = document.getElementById('editExamQuienPago').value;
    const tipoPago = document.getElementById('editExamTipoPago').value;
    const monto = parseFloat(document.getElementById('editExamMonto').value) || 0;
    const estado = document.getElementById('editExamEstado').value;
    const updatedExam = {
        id: editingExamId,
        fechaSolicitud: fecha,
        matricula: matricula,
        examenSolicitado: examenNombre,
        quienPago: quienPago,
        tipoPago: tipoPago,
        monto: monto,
        estado: estado
    };
    try {
        await saveExamToSupabase(updatedExam);
        closeExamEditModal();
        await loadAllData();
    } catch (error) { alert(error.message); }
}

// -------------------- GRÁFICOS --------------------
function updateAllCharts() {
    updateAvgChart();
    updateMissingChart();
    updateExamStatusChart();
}
function updateAvgChart() {
    const ctx = document.getElementById('avgChart').getContext('2d');
    const labels = students.map(s => `${s.matricula} - ${getFullName(s)}`);
    const promedios = students.map(s => computeStats(s.grades).finalAvg);
    if (charts.avg) charts.avg.destroy();
    charts.avg = new Chart(ctx, {
        type: 'bar',
        data: { labels, datasets: [{ label: 'Promedio final', data: promedios, backgroundColor: '#3b82f6', borderRadius: 8 }] },
        options: { responsive: true, maintainAspectRatio: true, scales: { y: { beginAtZero: true, max: 10 } } }
    });
}
function updateMissingChart() {
    const ctx = document.getElementById('missingChart').getContext('2d');
    const labels = students.map(s => `${s.matricula} - ${getFullName(s)}`);
    const missingCounts = students.map(s => computeStats(s.grades).missing);
    if (charts.missing) charts.missing.destroy();
    charts.missing = new Chart(ctx, {
        type: 'bar',
        data: { labels, datasets: [{ label: 'Materias faltantes', data: missingCounts, backgroundColor: '#f97316', borderRadius: 8 }] },
        options: { responsive: true, scales: { y: { beginAtZero: true, max: 22 } } }
    });
}
function updateExamStatusChart() {
    const ctx = document.getElementById('examStatusChart').getContext('2d');
    const pendiente = exams.filter(e => e.estado === 'Pendiente').length;
    const pagado = exams.filter(e => e.estado === 'Pagado').length;
    const validado = exams.filter(e => e.estado === 'Validado').length;
    if (charts.examStatus) charts.examStatus.destroy();
    charts.examStatus = new Chart(ctx, {
        type: 'doughnut',
        data: { labels: ['Pendiente', 'Pagado', 'Validado'], datasets: [{ data: [pendiente, pagado, validado], backgroundColor: ['#f59e0b', '#10b981', '#3b82f6'] }] },
        options: { responsive: true, plugins: { legend: { position: 'bottom' } } }
    });
}

// -------------------- INDICADOR DE CARGA --------------------
function showLoading(show) {
    let loader = document.getElementById('global-loader');
    if (!loader) {
        loader = document.createElement('div');
        loader.id = 'global-loader';
        loader.style.cssText = `
            position: fixed; inset-block-start: 0; inset-inline-start: 0; inline-size: 100%; block-size: 100%;
            background: rgba(0,0,0,0.5); display: flex; justify-content: center;
            align-items: center; z-index: 2000; color: white; font-size: 1.5rem;
            backdrop-filter: blur(2px);
        `;
        loader.innerHTML = '<div class="spinner"></div><p style="margin-inline-start:12px">Cargando...</p>';
        if (!document.querySelector('#spinner-style')) {
            const style = document.createElement('style');
            style.id = 'spinner-style';
            style.textContent = `
                .spinner { inline-size: 40px; block-size: 40px; border: 4px solid #f3f3f3; border-block-start: 4px solid #1e3c72; border-radius: 50%; animation: spin 1s linear infinite; }
                @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
            `;
            document.head.appendChild(style);
        }
        document.body.appendChild(loader);
    }
    loader.style.display = show ? 'flex' : 'none';
}

// -------------------- EVENTOS UI --------------------
function setupEventListeners() {
    document.getElementById('btnAddStudent').addEventListener('click', () => openStudentModal(null));
    document.getElementById('btnAddExam').addEventListener('click', () => openExamModal());
    document.getElementById('closeModalBtn').addEventListener('click', closeStudentModal);
    document.getElementById('cancelModalBtn').addEventListener('click', closeStudentModal);
    document.getElementById('closeExamModalBtn').addEventListener('click', closeExamModal);
    document.getElementById('cancelExamBtn').addEventListener('click', closeExamModal);
    document.getElementById('closeExamEditModalBtn').addEventListener('click', closeExamEditModal);
    document.getElementById('cancelExamEditBtn').addEventListener('click', closeExamEditModal);
    document.getElementById('studentForm').addEventListener('submit', saveStudentFromModal);
    document.getElementById('examForm').addEventListener('submit', saveExamFromModal);
    document.getElementById('examEditForm').addEventListener('submit', saveExamEditFromModal);

    const tabs = document.querySelectorAll('.tab-btn');
    const panes = document.querySelectorAll('.tab-pane');
    tabs.forEach(btn => {
        btn.addEventListener('click', () => {
            const tabId = btn.getAttribute('data-tab');
            tabs.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            panes.forEach(pane => pane.classList.remove('active-pane'));
            document.getElementById(`${tabId}-pane`).classList.add('active-pane');
            if (tabId === 'graficos') updateAllCharts();
        });
    });
}

// Inicializar
window.addEventListener('DOMContentLoaded', async () => {
    setupEventListeners();
    await loadAllData();
});