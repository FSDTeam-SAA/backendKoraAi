import mongoose from "mongoose";

const  aiSchema = new mongoose.Schema({
    userId:{
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    userMessage: {
        type: String,
        default: "",
        trim: true,
    },
    aireplay: {
        type: String,
        default: "",
        trim: true,
    },
    aisession_id: {
        type: String,
        default: "",
        trim: true,
    },
    airole: {
        type: String,
        default: "",
        trim: true,
    },
    aiuseId: {
        type: String,
        default: "",
        trim: true,
    },
},{timestamps: true});


const AiDataStore = mongoose.model("AiDataStore", aiSchema);

export default AiDataStore;