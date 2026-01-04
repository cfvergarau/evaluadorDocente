import React, { useState, useMemo } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
    BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LabelList, ReferenceLine,
    PieChart, Pie, Cell
} from 'recharts';
import {
    Upload, FileText, Download, TrendingUp, TrendingDown, Users, BookOpen, AlertCircle, Loader2, Plus, GripVertical, PieChart as PieChartIcon
} from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

// Helper for tailwind classes
function cn(...inputs) {
    return twMerge(clsx(inputs));
}

// PDF.js Worker Configuration (CDN)
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

// --- Logic & Parsing ---

const parsePdfText = async (file) => {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument(arrayBuffer).promise;
    let fullText = '';

    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();

        // Sort items by Y axis descending (Top of page -> Bottom), then X asc (Left -> Right)
        // Coords: (0,0) is bottom-left usually.
        const items = textContent.items.map(item => ({
            str: item.str,
            y: item.transform[5],
            x: item.transform[4]
        }));

        items.sort((a, b) => {
            const yDiff = b.y - a.y;
            if (Math.abs(yDiff) > 5) return yDiff; // Tolerance for "same line" row
            return a.x - b.x;
        });

        // Reconstruct lines
        let pageLines = [];
        if (items.length > 0) {
            let currentLineY = items[0].y;
            let currentLineStr = [];

            for (const item of items) {
                // If Y diff is significant, start new line
                if (Math.abs(item.y - currentLineY) > 5) {
                    pageLines.push(currentLineStr.join(' ')); // Space between distinct items
                    currentLineStr = [];
                    currentLineY = item.y;
                }
                currentLineStr.push(item.str);
            }
            if (currentLineStr.length > 0) {
                pageLines.push(currentLineStr.join(' '));
            }
        }

        fullText += pageLines.join('\n') + '\n';
    }

    return fullText;
};

const fixEncoding = (str) => {
    if (!str) return "";
    return str
        .replace(/Ã¡/g, "á")
        .replace(/Ã©/g, "é")
        .replace(/Ã­/g, "í")
        .replace(/Ã³/g, "ó")
        .replace(/Ãº/g, "ú")
        .replace(/Ã±/g, "ñ")
        .replace(/Ã/g, "Á")
        .replace(/Ã /g, "Á")
        .replace(/Ã‰/g, "É")
        .replace(/Ã /g, "Í")
        .replace(/Ã“/g, "Ó")
        .replace(/Ãš/g, "Ú")
        .replace(/Ã‘/g, "Ñ")
        .replace(/[ \t]+/g, " ") // Preserves newlines (\n), collapses only spaces/tabs
        .trim();
};

const extractData = (text, fileName) => {
    const cleanText = fixEncoding(text);

    // 1. Metadata Extraction
    let teacherName = "Desconocido";
    let subject = fileName.replace('.pdf', '');

    // Regex Update:
    // 1. Allowed chars: Added 0-9, '-', '(', ')' to capture RUT (e.g. "Claudio (12.345...)")
    // 2. Lookahead: Added "Período", "Periodo", "Campus", "Carrera", "Rut" to stop capture correctly.
    const teacherMatch = cleanText.match(/(?:Profesor|Docente)\s*[:.]?\s*([A-Za-z0-9\u00C0-\u00FF\s\.,\(\)\-]+?)(?=\s*(?:Asignatura|Curso|Estudiantes|Período|Periodo|Campus|Carrera|Rut|$))/i);

    if (teacherMatch) {
        teacherName = teacherMatch[1].trim();
        // Remove RUT: (9.571.589-3) or similar patterns
        teacherName = teacherName.replace(/\s*\([\d\.]+-?[\dkK]?\)/g, "").trim();
    }

    // Regex Update:
    // Added "Sección", "Seccion", "Grupo" to lookahead to stop subject capture correctly.
    const subjectMatch = cleanText.match(/(?:Asignatura|Curso)\s*[:.]?\s*([A-Za-z0-9\u00C0-\u00FF\s\.\-,\(\)]+?)(?=\s*(?:Semestre|Carrera|Código|Sección|Seccion|Grupo|$))/i);

    if (subjectMatch) subject = subjectMatch[1].trim();

    const splitPattern = /([A-Za-z\u00C0-\u00FF\s\.,]+?)\s*[-–]\s*([A-Za-z0-9\u00C0-\u00FF\s\.\(\)]+)/;
    if (teacherName === "Desconocido" || teacherName.length < 3) {
        const possibleComposite = subject.match(splitPattern);
        if (possibleComposite) {
            teacherName = possibleComposite[1].trim();
            subject = possibleComposite[2].trim();
        } else {
            // Fallback to filename IF metadata extraction failed completely
            const nameComposite = fileName.replace('.pdf', '').match(splitPattern);
            if (nameComposite) {
                teacherName = nameComposite[1].trim();
                subject = nameComposite[2].trim();
            }
        }
    }
    // Cleanup
    teacherName = teacherName.replace(/^(Prof\.|Dr\.|Mg\.)\s*/i, "").replace(/\n/g, " ").trim();

    // Subject Cleanup: Remove "Surname, I. - " prefix if present (e.g. "Alarcon, C. - Subject")
    // Regex explains: Starts with letters/spaces (Surname), comma, space, Initial, optional dot, space, hyphen/dash, space.
    subject = subject.replace(/^[A-Za-z\u00C0-\u00FF\s]+,\s*[A-Za-z]\.?\s*[-–]\s*/, "");
    subject = subject.replace(/\n/g, " ").trim();

    // Helper to extract reasonable counts (filters out years > 1000)
    const extractCount = (regex) => {
        const matches = [...cleanText.matchAll(regex)];
        for (const m of matches) {
            const val = parseInt(m[1]);
            if (val < 1000) return val;
        }
        return 0;
    };

    const enrolled = extractCount(/(?:Inscritos|Matriculados|Estudiantes)(?:\D{0,20})(\d+)/gi);

    // Priority Strategy for Surveyed: "6 / 75%" format which is unique to Encuestados
    let surveyed = 0;
    const slashMatch = cleanText.match(/(\d+)\s*\/\s*\d+%/);
    if (slashMatch) {
        surveyed = parseInt(slashMatch[1]);
    } else {
        // Fallback
        surveyed = extractCount(/(?:Encuestados|Respondieron|Respuestas|Cuestionarios|Evaluaciones)(?:\D{0,35}?)(\d+)/gi);
    }


    // 2. Score Extraction (Questions 1-20 specific)
    // State Machine Approach
    const lines = cleanText.split('\n');
    let totalScore = 0;
    let countScores = 0;

    let currentQ = null;

    const startPattern = /^\s*(\d{1,2})[\.\s]+(.*)/; // "1. Text" or "1 Text"
    const isPercRow = (l) => l.includes('%');

    for (let line of lines) {
        line = line.trim();
        if (!line) continue;

        const sMatch = line.match(startPattern);
        const hasScores = isPercRow(line);

        let newQId = null;
        if (sMatch) {
            const id = parseInt(sMatch[1]);
            if (id >= 1 && id <= 20) newQId = id;
        }

        if (newQId && hasScores) {
            processScoreRow(line);
            currentQ = null;
        }
        else if (newQId) {
            currentQ = { id: newQId, text: line };
        }
        else if (currentQ && hasScores) {
            processScoreRow(line);
            currentQ = null;
        }
    }

    function processScoreRow(rowStr) {
        const numbersStr = rowStr;
        let scoreToUse = null;

        // Strategy A: Percentage Delimiter
        const lastPercIndex = numbersStr.lastIndexOf('%');

        if (lastPercIndex !== -1) {
            const afterPerc = numbersStr.substring(lastPercIndex + 1);
            const numsAfter = afterPerc.match(/(\d+[.,]?\d*)/g);
            if (numsAfter) {
                const validAfter = numsAfter.map(n => parseFloat(n.replace(',', '.'))).filter(n => n >= 1.0 && n <= 7.0);
                if (validAfter.length > 0) {
                    scoreToUse = validAfter[0];
                }
            }
        }

        if (scoreToUse !== null) {
            totalScore += scoreToUse;
            countScores++;
        }
    }

    let finalAverage = 0;
    if (countScores > 0) {
        finalAverage = totalScore / countScores;
    } else {
        const allNumbers = cleanText.match(/(\d[.,]\d{1,2})/g);
        const potentialScores = (allNumbers || [])
            .map(n => parseFloat(n.replace(',', '.')))
            .filter(n => n >= 1.0 && n <= 7.0);
        if (potentialScores.length > 0) {
            finalAverage = potentialScores.reduce((a, b) => a + b, 0) / potentialScores.length;
        }
    }

    return {
        teacherName,
        subject,
        enrolled,
        surveyed,
        rawAverage: finalAverage
    };
};


// --- Components ---

const FileUpload = ({ onFilesProcessed, isProcessing, compact = false }) => {
    const handleFileChange = async (e) => {
        if (e.target.files && e.target.files.length > 0) {
            await processFiles(Array.from(e.target.files));
        }
    };

    const processFiles = async (files) => {
        onFilesProcessed([], true);
        const results = [];

        for (const file of files) {
            if (file.type !== 'application/pdf') continue;
            try {
                const text = await parsePdfText(file);
                const data = extractData(text, file.name);
                results.push(data);
            } catch (err) {
                console.error("Error parsing PDF:", err);
            }
        }
        onFilesProcessed(results, false);
    };

    return (
        <div className={cn(
            "border-2 border-dashed border-blue-300 bg-blue-50 rounded-xl flex flex-col items-center justify-center cursor-pointer hover:bg-blue-100 transition-colors relative text-blue-600",
            compact ? "h-32" : "h-64"
        )}>
            <input
                type="file"
                multiple
                accept=".pdf"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                onChange={handleFileChange}
                disabled={isProcessing}
            />
            {isProcessing ? (
                <div className="flex flex-col items-center">
                    <Loader2 className="w-8 h-8 animate-spin mb-2" />
                    <p className="font-semibold text-sm">Procesando...</p>
                </div>
            ) : (
                <div className="flex flex-col items-center">
                    {compact ? <Plus className="w-8 h-8 mb-1" /> : <Upload className="w-12 h-12 mb-2" />}
                    <p className={cn("font-bold", compact ? "text-base" : "text-lg")}>
                        {compact ? "Agregar más archivos" : "Arrastra tus PDF aquí"}
                    </p>
                    {!compact && <p className="text-sm">o haz clic para seleccionar</p>}
                </div>
            )}
        </div>
    );
};

const RankingList = ({ title, teachers, type }) => (
    <div className="bg-white rounded-xl shadow-sm p-5 border border-gray-100 flex flex-col h-full">
        <h3 className={cn("text-sm font-bold uppercase tracking-wide mb-4 flex items-center gap-2",
            type === 'top' ? "text-green-600" : "text-red-500"
        )}>
            {type === 'top' ? <TrendingUp size={18} /> : <TrendingDown size={18} />}
            {title}
        </h3>
        <div className="space-y-3 flex-1 overflow-y-auto max-h-[400px]">
            {teachers.map((t, idx) => (
                <div key={idx} className="flex items-start justify-between p-3 rounded-lg bg-gray-50 border border-gray-100 text-sm">
                    <div className="flex gap-3 text-left w-full">
                        <div className={cn("w-6 h-6 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-bold text-white mt-0.5",
                            type === 'top' ? "bg-green-500" : "bg-red-500"
                        )}>
                            {idx + 1}
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="font-semibold text-gray-800 leading-tight">{t.name}</div>
                            <div className="text-xs text-gray-600 mt-0.5 leading-snug break-words">
                                {t.subjects.map(s => s.subject).join(', ')}
                            </div>
                        </div>
                    </div>
                    <div className="text-right pl-2 shrink-0">
                        <div className={cn("font-bold text-base", type === 'top' ? "text-green-600" : "text-red-500")}>
                            {t.pFinal.toFixed(2)}
                        </div>
                    </div>
                </div>
            ))}
            {teachers.length === 0 && <div className="text-gray-400 text-sm italic text-center py-4">Sin datos</div>}
        </div>
    </div>
);

const PerformanceChart = ({ data }) => {
    const COLORS = ['#22c55e', '#ef4444']; // Green-500, Red-500

    if (!data || data.length === 0) return null;

    return (
        <div className="bg-white rounded-xl shadow-sm p-5 border border-gray-100 flex flex-col items-center">
            <h3 className="text-gray-800 font-bold mb-2 flex items-center gap-2 text-sm uppercase tracking-wide self-start">
                <PieChartIcon className="text-blue-500" size={18} />
                Desempeño Docente
            </h3>
            <div className="w-full h-48 relative">
                <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                        <Pie
                            data={data}
                            innerRadius={40}
                            outerRadius={60}
                            paddingAngle={5}
                            dataKey="value"
                        >
                            {data.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                            ))}
                        </Pie>
                        <Tooltip contentStyle={{ borderRadius: '8px', padding: '5px' }} />
                    </PieChart>
                </ResponsiveContainer>
                {/* Centered Labels for Counts */}
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="text-2xl font-bold text-slate-700 opacity-20">
                        {data.reduce((a, b) => a + b.value, 0)}
                    </span>
                </div>
            </div>

            <div className="w-full space-y-2 mt-2">
                <div className="flex justify-between items-center text-xs">
                    <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-green-500"></div>
                        <span className="text-gray-600">Sobre Promedio</span>
                    </div>
                    <span className="font-bold text-gray-800">{data[0].value}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                    <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-red-500"></div>
                        <span className="text-gray-600">Bajo Promedio</span>
                    </div>
                    <span className="font-bold text-gray-800">{data[1].value}</span>
                </div>
            </div>
        </div>
    );
}

// --- Main App ---

export default function App() {
    const [teachersData, setTeachersData] = useState([]);
    const [loading, setLoading] = useState(false);

    const processedStats = useMemo(() => {
        if (teachersData.length === 0) return null;

        // Group by Teacher
        const grouped = {};
        teachersData.forEach(item => {
            // Normalize name to aggregate correctly despite minor formatting diffs
            const nameKey = item.teacherName.trim().toUpperCase();
            if (!grouped[nameKey]) {
                grouped[nameKey] = {
                    name: item.teacherName, // Keep original casing
                    subjects: [],
                    totalSurveyed: 0
                };
            }
            grouped[nameKey].subjects.push(item);
            grouped[nameKey].totalSurveyed += item.surveyed;
        });

        const results = Object.values(grouped).map(teacher => {
            let pFinal = 0;
            if (teacher.totalSurveyed > 0) {
                teacher.subjects.forEach(subj => {
                    const weight = subj.surveyed / teacher.totalSurveyed;
                    pFinal += weight * subj.rawAverage;
                });
            } else {
                pFinal = teacher.subjects.reduce((acc, s) => acc + s.rawAverage, 0) / teacher.subjects.length;
            }
            return { ...teacher, pFinal: parseFloat(pFinal.toFixed(2)) };
        });

        results.sort((a, b) => b.pFinal - a.pFinal);

        // Global Average
        const validScores = results.map(r => r.pFinal).filter(s => !isNaN(s));
        const globalAvg = validScores.length > 0
            ? validScores.reduce((a, b) => a + b, 0) / validScores.length
            : 0;

        // Performance Distribution
        const above = results.filter(r => r.pFinal >= globalAvg).length;
        const below = results.filter(r => r.pFinal < globalAvg).length;
        const distribution = [
            { name: 'Sobre Promedio', value: above },
            { name: 'Bajo Promedio', value: below }
        ];

        // Top subjects
        const allSubjects = teachersData.map(t => ({
            subject: t.subject,
            surveyed: t.surveyed,
            enrolled: t.enrolled
        })).sort((a, b) => b.surveyed - a.surveyed).slice(0, 3);

        return {
            ranking: results,
            top3: results.slice(0, 3),
            bottom3Sorted: [...results].sort((a, b) => a.pFinal - b.pFinal).slice(0, 3),
            topSubjects: allSubjects,
            globalAverage: parseFloat(globalAvg.toFixed(2)),
            distribution
        };
    }, [teachersData]);


    const handleFilesProcessed = (newResults, isLoading) => {
        if (isLoading) {
            setLoading(true);
        } else {
            setTeachersData(prev => [...prev, ...newResults]);
            setLoading(false);
        }
    };

    const downloadCSV = () => {
        const headers = "Profesor,Asignatura,Inscritos,Encuestados,Nota Promedio\n";
        const rows = teachersData.map(t =>
            `"${t.teacherName}","${t.subject}",${t.enrolled},${t.surveyed},${t.rawAverage.toFixed(2)}`
        ).join("\n");

        // BOM for Excel
        const blob = new Blob(["\uFEFF" + headers + rows], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "evaluacion_docente.csv";
        link.click();
        URL.revokeObjectURL(url);
    };

    return (
        <div className="min-h-screen bg-slate-50 font-sans text-slate-800">

            {/* Navbar */}
            <header className="bg-white border-b border-gray-200 sticky top-0 z-10 px-6 py-4 flex justify-between items-center shadow-sm">
                <div className="flex items-center gap-3">
                    <div className="bg-blue-600 p-2 rounded-lg text-white shadow-blue-200">
                        <BookOpen size={24} />
                    </div>
                    <h1 className="text-xl font-bold bg-gradient-to-r from-blue-700 to-blue-500 bg-clip-text text-transparent">
                        Evaluación Docente
                    </h1>
                </div>
                <button
                    onClick={downloadCSV}
                    disabled={teachersData.length === 0}
                    className="flex items-center gap-2 bg-slate-800 text-white px-5 py-2.5 rounded-lg hover:bg-slate-700 transition disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium shadow-sm hover:shadow-md"
                >
                    <Download size={18} />
                    Exportar Base de Datos (.csv)
                </button>
            </header>


            <div className="container mx-auto p-6 grid grid-cols-1 lg:grid-cols-4 gap-6">

                {/* Sidebar */}
                <aside className="lg:col-span-1 space-y-6 flex flex-col">
                    {/* Top Subjects Widget */}
                    <div className="bg-white rounded-xl shadow-sm p-5 border border-gray-100">
                        <h3 className="text-gray-800 font-bold mb-4 flex items-center gap-2 text-sm uppercase tracking-wide">
                            <Users className="text-blue-500" size={18} />
                            Asignaturas Más Evaluadas
                        </h3>
                        <div className="space-y-3">
                            {processedStats?.topSubjects.map((subj, idx) => (
                                <div key={idx} className="flex items-start justify-between p-3 bg-slate-50 rounded-lg border border-slate-100 text-sm">
                                    <div className="flex gap-2.5 items-start text-left">
                                        <span className="font-bold text-gray-400 mt-0.5">#{idx + 1}</span>
                                        <span className="font-medium text-slate-700 leading-tight">
                                            {subj.subject}
                                        </span>
                                    </div>
                                    <span className="text-xs font-bold bg-blue-100 text-blue-700 px-2 py-1 rounded-full whitespace-nowrap h-fit ml-2" title="Encuestados">
                                        {subj.surveyed}
                                    </span>
                                </div>
                            )) || <div className="text-gray-400 text-sm italic py-4 text-center">Sin datos</div>}
                        </div>
                    </div>

                    {/* NEW: Performance Distribution Chart */}
                    {processedStats && <PerformanceChart data={processedStats.distribution} />}

                    {/* Quick Upload Widget (Small) */}
                    {teachersData.length > 0 && (
                        <div className="bg-white rounded-xl shadow-sm p-4 border border-gray-100 mt-auto">
                            <h3 className="text-xs font-bold text-gray-500 uppercase mb-2">Agregar Archivos</h3>
                            <FileUpload onFilesProcessed={handleFilesProcessed} isProcessing={loading} compact={true} />
                        </div>
                    )}
                </aside>

                {/* Main Content */}
                <main className="lg:col-span-3 space-y-6">

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 h-auto">
                        <RankingList
                            title="3 Mejores Puntajes"
                            teachers={processedStats?.top3 || []}
                            type="top"
                        />
                        <RankingList
                            title="3 Peores Puntajes"
                            teachers={processedStats?.bottom3Sorted || []}
                            type="bottom"
                        />
                    </div>

                    <div className="bg-white rounded-xl shadow-sm p-6 border border-gray-100 min-h-[500px]">
                        <div className="flex justify-between items-center mb-6">
                            <h3 className="text-lg font-bold text-gray-800">Ranking General (Promedio Ponderado)</h3>
                            {processedStats && (
                                <div className="text-sm font-medium text-gray-500 bg-gray-100 px-3 py-1 rounded-full border border-gray-200">
                                    Promedio Carrera: <span className="font-bold text-gray-800">{processedStats.globalAverage}</span>
                                </div>
                            )}
                        </div>

                        {processedStats && processedStats.ranking.length > 0 ? (
                            <div className="h-[450px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart
                                        data={processedStats.ranking}
                                        margin={{ top: 20, right: 30, left: 20, bottom: 100 }}
                                    >
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                                        <XAxis
                                            dataKey="name"
                                            axisLine={false}
                                            tickLine={false}
                                            angle={-45}
                                            textAnchor="end"
                                            interval={0}
                                            tick={{ fill: '#64748B', fontSize: 11 }}
                                        />
                                        <YAxis
                                            domain={[0, 7]}
                                            axisLine={false}
                                            tickLine={false}
                                            tick={{ fill: '#64748B', fontSize: 12 }}
                                        />
                                        <Tooltip
                                            cursor={{ fill: '#F1F5F9', opacity: 0.5 }}
                                            contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                                        />
                                        <ReferenceLine
                                            y={processedStats.globalAverage}
                                            stroke="#94A3B8"
                                            strokeDasharray="4 4"
                                            label={{ value: `Promedio: ${processedStats.globalAverage}`, position: 'right', fill: '#94A3B8', fontSize: 12 }}
                                        />
                                        <Bar
                                            dataKey="pFinal"
                                            fill="#3B82F6"
                                            radius={[4, 4, 0, 0]}
                                            barSize={50}
                                        >
                                            <LabelList dataKey="pFinal" position="top" fill="#475569" fontSize={11} fontWeight={600} />
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-gray-400 py-20">
                                <TrendingUp size={48} className="mb-4 opacity-20" />
                                <p>Carga archivos PDF para visualizar el ranking</p>
                            </div>
                        )}
                    </div>

                    {teachersData.length === 0 && (
                        <div className="bg-white rounded-xl shadow-sm p-8 border border-gray-100 text-center">
                            <h3 className="text-xl font-bold text-gray-800 mb-2">Comenzar Análisis</h3>
                            <p className="text-gray-500 mb-6 max-w-md mx-auto">Sube los reportes PDF de evaluación docente para generar las estadísticas automáticamente.</p>
                            <div className="max-w-xl mx-auto">
                                <FileUpload onFilesProcessed={handleFilesProcessed} isProcessing={loading} />
                            </div>
                        </div>
                    )}

                </main>

            </div>
        </div>
    );
}
